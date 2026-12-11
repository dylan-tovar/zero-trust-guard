import { accessSync, constants, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { EngineApi, settledStats, type Policy, type PolicyContent } from './adapters/engine-api.js';
import { Harness, REPO_ROOT, type Stack } from './adapters/harness.js';
import { k6Version, measureLatency } from './adapters/k6.js';
import { loadDemoData, type DemoData } from './adapters/seed-users.js';
import { demoOrigin, engineOrigin, runConfig, smokeConfig, SMOKE_RUNS } from './config/run-config.js';
import { assertNoOptions } from './config/memory-options.js';
import { guardedFetch, type Fetch } from './config/targets.js';
import { gate } from './domain/gate.js';
import { mergeLegit } from './domain/legit-behavior.js';
import { buildReport, renderMarkdown, type AbuseResult, type Group, type Report } from './report/report.js';
import { runAbuse, type AbuseSpec } from './scenarios/abuse.js';
import { runLegit } from './scenarios/legit.js';
import { runRepeatOffender, runSharedAddress } from './scenarios/memory.js';
import { runRejections } from './scenarios/rejections.js';
import { KNOWN_FALSE_NEGATIVES, RESERVED } from './scenarios/reserved.js';
import { distributedVariants, renderDistributed, sessionPlans } from './scenarios/distributed.js';
import { renderSweep, sweepVariants } from './scenarios/sweep.js';
import { TUNING } from './scenarios/tuning.js';

const USAGE = `Usage: pnpm bench run [options]
       pnpm bench memory       checks that a repeat offender is remembered and their neighbours are spared; takes no options
       pnpm bench sweep        maps where an enumeration stops being blocked (about 20 minutes); takes --seed and --out
       pnpm bench distributed  splits an enumeration over several sessions (a few minutes); takes --seed and --out
  --suite <name>                 tuning, reserved, known (false negatives only) or all (default)
  --seed <n>                     schedule and choices (default: 20261207)
  --policy <file.json>           publish this policy before each run: { rules, thresholds, allowlist }
  --baseline <report.json>       add a before and after table against an earlier report
  --out <dir>                    default: bench-results/<timestamp>
  --skip-latency                 do not run k6
  --smoke                        short regression check for CI: tuning only, no k6, exit 1 on a regression
Environment: BENCH_DATABASE_URL, BENCH_REDIS_URL (defaults match "pnpm up").`;

const version = (path: string): string => (JSON.parse(readFileSync(join(REPO_ROOT, path), 'utf8')) as { version: string }).version;

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      suite: { type: 'string' },
      smoke: { type: 'boolean', default: false },
      seed: { type: 'string' },
      policy: { type: 'string' },
      baseline: { type: 'string' },
      out: { type: 'string' },
      'skip-latency': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (positionals[0] === 'memory' && !values.help) {
    assertNoOptions(values);
    return memory();
  }
  const mapping = positionals[0] === 'sweep' ? sweep : positionals[0] === 'distributed' ? distributed : undefined;
  if (mapping && !values.help) {
    const { seed, out, ...others } = values;
    assertNoOptions(others, `${positionals[0]} only takes --seed and --out, not`);
    return mapping(parseSeed(seed), out);
  }
  if (values.help || positionals[0] !== 'run') {
    process.stdout.write(`${USAGE}\n`);
    process.exitCode = values.help ? 0 : 1;
    return;
  }
  if (values.smoke && values.suite !== undefined) throw new Error('--smoke always runs the tuning scenarios: do not pass --suite');
  const suite = values.smoke ? 'tuning' : (values.suite ?? 'all');
  if (suite !== 'tuning' && suite !== 'reserved' && suite !== 'known' && suite !== 'all') throw new Error(`unknown suite: ${suite}`);
  const seed = parseSeed(values.seed);

  const read = <T>(path: string): T => JSON.parse(readFileSync(from(path), 'utf8')) as T;
  const override = values.policy ? read<PolicyContent>(values.policy) : undefined;
  const baseline = values.baseline ? read<Report>(values.baseline) : undefined;

  const base = runConfig(process.env, seed);
  const config = values.smoke ? smokeConfig(base) : base;
  const fetchImpl = guardedFetch(config.allowedOrigins);
  const harness = new Harness(config);
  const log = (message: string) => process.stdout.write(`${message}\n`);

  const grouped = (group: Group, specs: readonly AbuseSpec[], ...suites: string[]): [Group, AbuseSpec][] =>
    suite === 'all' || suites.includes(suite) ? specs.map((spec) => [group, spec]) : [];
  const abuse = [
    ...grouped('tuning', TUNING, 'tuning'),
    ...grouped('reserved', RESERVED, 'reserved'),
    ...grouped('known-false-negative', KNOWN_FALSE_NEGATIVES, 'reserved', 'known'),
  ];

  const engineStats: Record<string, number> = {};
  let policy: Policy | undefined;

  /** Fresh services and Redis state, the policy under test, and the engine's counters afterwards. */
  const withStack = async <T>(work: (engine: EngineApi, stack: Stack) => Promise<T>): Promise<T> => {
    const stack = await harness.start();
    try {
      const engine = new EngineApi(engineOrigin(config), stack, fetchImpl);
      policy = await engine.activePolicy();
      // The database is shared by the whole bench run, so the override is published once.
      if (override && policy.version === 1) policy = await engine.publishPolicy(override, 'purple-bench run');
      const result = await work(engine, stack);
      for (const [key, count] of Object.entries(await settledStats(() => engine.stats()))) engineStats[key] = (engineStats[key] ?? 0) + count;
      return result;
    } finally {
      await stack.stop();
    }
  };

  const out = outputDir(values.out);

  log('preparing a temporary database');
  try {
    await harness.prepare();
    const data = await loadDemoData(harness.databaseUrl);
    const origin = demoOrigin(config);

    const { users, groupSize } = config.legit;
    if (data.users.length < users) throw new Error(`the seed has ${data.users.length} users, the run needs ${users}`);
    const groups = [];
    for (let offset = 0; offset < users; offset += groupSize) {
      const emails = data.users.slice(offset, Math.min(offset + groupSize, users));
      log(`legitimate traffic, users ${offset + 1}-${offset + emails.length} of ${users}`);
      groups.push(await withStack((engine) => runLegit(config, { emails, offset }, origin, data, engine, fetchImpl)));
    }
    const legit = mergeLegit(groups);
    log('rejection scenarios');
    const rejections = await withStack(() => runRejections(config, origin, data, fetchImpl));

    const results: AbuseResult[] = [];
    for (const [group, spec] of abuse) {
      const runs = [];
      const total = values.smoke ? SMOKE_RUNS : spec.runs;
      for (let run = 0; run < total; run++) {
        log(`${spec.id} ${run + 1}/${total}`);
        runs.push(await withStack((engine) => runAbuse(spec, { seed: config.seed, run, origin, data, engine, fetch: fetchImpl })));
      }
      results.push({ id: spec.id, group, runs });
    }

    const k6 = await k6Version();
    let latency;
    if (!values['skip-latency'] && !values.smoke && k6) {
      log('latency with and without the SDK (k6)');
      // A failed k6 run must not throw away the scenarios already measured.
      latency = await measureLatency(config, harness).catch((error: Error) => {
        log(`latency not measured: ${error.message}`);
        return undefined;
      });
    } else if (!k6) {
      log('k6 not found: latency will be reported as not measured');
    }

    const report = buildReport({
      generatedAt: new Date().toISOString(),
      config: {
        seed: config.seed,
        mode: 'full',
        sdkVersion: version('packages/guard-sdk/package.json'),
        engineVersion: version('apps/risk-engine/package.json'),
        k6Version: k6,
        machine: `${platform()} ${release()}, ${cpus().length} x ${cpus()[0]?.model ?? 'unknown'}, Node ${process.version}`,
        suite,
        scenarios: { legit: config.legit, rejectionRounds: config.rejectionRounds, abuse: abuse.map(([, spec]) => spec) },
      },
      policy: policy!,
      legit,
      rejections,
      abuse: results,
      latency,
      engineStats,
    });

    writeFileSync(join(out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
    writeFileSync(join(out, 'report.md'), renderMarkdown(report, baseline));
    for (const m of report.metrics) log(`${m.status.padEnd(12)} ${m.name}: ${m.value === null ? 'n/a' : `${m.value} ${m.unit}`} (${m.sample})`);
    log(`report written to ${out}`);
    if (values.smoke) {
      const failures = gate(report);
      for (const failure of failures) log(`REGRESSION ${failure}`);
      log(failures.length === 0 ? 'smoke check passed' : 'smoke check failed');
      if (failures.length > 0) process.exitCode = 1;
    }
  } finally {
    await harness.dispose();
  }
}

function parseSeed(value: string | undefined): number | undefined {
  const seed = value === undefined ? undefined : Number(value);
  if (seed !== undefined && !Number.isSafeInteger(seed)) throw new Error('--seed must be an integer');
  return seed;
}

// pnpm runs the script inside the package; paths are meant from where the command was typed.
const from = (path: string): string => resolve(process.env.INIT_CWD ?? process.cwd(), path);

/** Created before any scenario: an unwritable folder must not be discovered after the whole run. */
function outputDir(requested: string | undefined): string {
  const out = from(requested ?? join(REPO_ROOT, 'bench-results', new Date().toISOString().replaceAll(':', '-')));
  mkdirSync(out, { recursive: true });
  accessSync(out, constants.W_OK);
  return out;
}

interface Mapping<V, R> {
  /** Name of the report files. */
  readonly name: string;
  readonly variants: readonly V[];
  readonly label: (variant: V) => string;
  readonly measure: (variant: V, context: { seed: number; origin: string; data: DemoData; engine: EngineApi; fetch: Fetch }) => Promise<R>;
  readonly render: (results: readonly R[], run: { seed: number; generatedAt: string }) => string;
}

/** Each variant gets fresh services and the default policy, so one block cannot help catch the next. */
async function mapVariants<V, R>(mapping: Mapping<V, R>, seed: number | undefined, requestedOut: string | undefined): Promise<void> {
  const config = runConfig(process.env, seed);
  const fetchImpl = guardedFetch(config.allowedOrigins);
  const harness = new Harness(config);
  const out = outputDir(requestedOut);
  const results: R[] = [];
  const generatedAt = new Date().toISOString();
  /** Written after every variant: a failure near the end must not throw away what was measured. */
  const save = (): string => {
    const markdown = mapping.render(results, { seed: config.seed, generatedAt });
    writeFileSync(join(out, `${mapping.name}.json`), `${JSON.stringify({ seed: config.seed, generatedAt, results }, null, 2)}\n`);
    writeFileSync(join(out, `${mapping.name}.md`), markdown);
    return markdown;
  };
  try {
    await harness.prepare();
    const data = await loadDemoData(harness.databaseUrl);
    for (const [i, variant] of mapping.variants.entries()) {
      process.stdout.write(`${i + 1}/${mapping.variants.length} ${mapping.label(variant)}\n`);
      const stack = await harness.start();
      try {
        const engine = new EngineApi(engineOrigin(config), stack, fetchImpl);
        results.push(await mapping.measure(variant, { seed: config.seed, origin: demoOrigin(config), data, engine, fetch: fetchImpl }));
        save();
      } finally {
        await stack.stop();
      }
    }
  } finally {
    await harness.dispose();
  }
  process.stdout.write(`\n${save()}\nreport written to ${out}\n`);
}

const sweep = (seed: number | undefined, out: string | undefined): Promise<void> =>
  mapVariants(
    {
      name: 'sweep',
      variants: sweepVariants(),
      label: (variant) => variant.spec.id,
      measure: async (variant, context) => ({ variant, run: await runAbuse(variant.spec, { ...context, run: 0 }) }),
      render: renderSweep,
    },
    seed,
    out,
  );

const distributed = (seed: number | undefined, out: string | undefined): Promise<void> =>
  mapVariants(
    {
      name: 'distributed',
      variants: distributedVariants(),
      label: (v) => `${v.sessions} sessions, ${v.accounts === 'one' ? 'one account' : 'separate accounts'}`,
      measure: async (variant, context) => ({
        variant,
        runs: await Promise.all(sessionPlans(variant, context.data).map(({ spec, email }) => runAbuse(spec, { ...context, run: 0, email }))),
      }),
      render: renderDistributed,
    },
    seed,
    out,
  );

/** Pass or fail, no report: each scenario gets fresh services and the default policy. */
async function memory(): Promise<void> {
  const config = runConfig(process.env);
  const fetchImpl = guardedFetch(config.allowedOrigins);
  const harness = new Harness(config);
  try {
    await harness.prepare();
    const context = { origin: demoOrigin(config), data: await loadDemoData(harness.databaseUrl), fetch: fetchImpl };
    for (const scenario of [runRepeatOffender, runSharedAddress]) {
      const stack = await harness.start();
      try {
        for (const check of await scenario(context)) {
          process.stdout.write(`${check.passed ? 'PASS' : 'FAIL'} ${check.name}\n`);
          if (!check.passed) process.exitCode = 1;
        }
      } finally {
        await stack.stop();
      }
    }
  } finally {
    await harness.dispose();
  }
}

await main();
