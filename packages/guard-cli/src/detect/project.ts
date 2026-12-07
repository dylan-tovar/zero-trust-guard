import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import semver from 'semver';

export type PackageManager = 'pnpm' | 'yarn' | 'bun' | 'npm';

export const SUPPORTED_NEST_MAJORS = [10, 11, 12] as const;

/** The project cannot be set up. Nothing has been changed when this is thrown. */
export class DetectionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DetectionError';
  }
}

export interface ProjectInfo {
  readonly root: string;
  readonly nestMajor?: number;
  readonly packageManager: PackageManager;
  /** False when the manager was assumed (no lock file, no `packageManager` field). */
  readonly packageManagerDetected: boolean;
  readonly warnings: readonly string[];
  hasDependency(name: string): boolean;
}

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  packageManager?: string;
}

const LOCK_FILES: ReadonlyArray<readonly [string, PackageManager]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['yarn.lock', 'yarn'],
  ['bun.lock', 'bun'],
  ['bun.lockb', 'bun'],
  ['package-lock.json', 'npm'],
];

const exists = (path: string) => access(path).then(() => true, () => false);

async function readJson<T>(path: string, label: string): Promise<T> {
  let raw: string;
  try {
    raw = await readFile(path, 'utf8');
  } catch {
    throw new DetectionError(`${label} not found. Run this command from the root of a NestJS project.`);
  }
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new DetectionError(`${label} is not valid JSON.`);
  }
}

async function nestMajorOf(root: string, declared: string): Promise<number | undefined> {
  try {
    const installed = JSON.parse(await readFile(join(root, 'node_modules/@nestjs/core/package.json'), 'utf8')) as {
      version?: string;
    };
    const major = installed.version ? semver.major(installed.version) : undefined;
    if (major !== undefined) return major;
  } catch {
    // Not installed yet: fall back to the declared range.
  }
  const range = semver.validRange(declared);
  return range ? semver.minVersion(range)?.major : undefined;
}

/** Lock files in `root`, or in the closest parent (workspaces keep one at the repo root). */
async function findLockFiles(root: string): Promise<{ dir: string; files: string[] } | undefined> {
  for (let dir = root; ; dir = dirname(dir)) {
    const files: string[] = [];
    for (const [file] of LOCK_FILES) if (await exists(join(dir, file))) files.push(file);
    if (files.length > 0) return { dir, files };
    if (dirname(dir) === dir) return undefined;
  }
}

async function detectPackageManager(
  root: string,
  pkg: PackageJson,
  warnings: string[],
): Promise<{ manager: PackageManager; detected: boolean }> {
  const locks = await findLockFiles(root);
  if (locks) {
    const chosen = LOCK_FILES.find(([file]) => locks.files.includes(file))![1];
    if (locks.files.length > 1) warnings.push(`Found several lock files (${locks.files.join(', ')}); using ${chosen}.`);
    if (locks.dir !== root) warnings.push(`Using the lock file in ${locks.dir} (workspace root).`);
    return { manager: chosen, detected: true };
  }
  const field = pkg.packageManager?.split('@')[0];
  if (field === 'pnpm' || field === 'yarn' || field === 'bun' || field === 'npm') {
    return { manager: field, detected: true };
  }
  warnings.push('No lock file found; assuming npm.');
  return { manager: 'npm', detected: false };
}

/** Checks that `root` is a NestJS-on-Express project and finds its package manager. */
export async function detectProject(root: string): Promise<ProjectInfo> {
  const pkg = await readJson<PackageJson>(join(root, 'package.json'), 'package.json');
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };

  const core = deps['@nestjs/core'];
  if (!core) {
    throw new DetectionError('This does not look like a NestJS project: @nestjs/core is not in package.json.');
  }
  if (!deps['@nestjs/platform-express']) {
    throw new DetectionError(
      deps['@nestjs/platform-fastify']
        ? 'This project uses Fastify. The SDK supports NestJS on Express only.'
        : 'Could not find @nestjs/platform-express. The SDK supports NestJS on Express only.',
    );
  }

  const warnings: string[] = [];
  const nestMajor = await nestMajorOf(root, core);
  if (nestMajor === undefined) {
    warnings.push(`Could not determine the NestJS version from "${core}"; the SDK needs Nest 10, 11 or 12.`);
  } else if (!(SUPPORTED_NEST_MAJORS as readonly number[]).includes(nestMajor)) {
    throw new DetectionError(`NestJS ${nestMajor} is not supported. The SDK needs Nest 10, 11 or 12.`);
  }

  const pm = await detectPackageManager(root, pkg, warnings);
  return {
    root,
    nestMajor,
    packageManager: pm.manager,
    packageManagerDetected: pm.detected,
    warnings,
    hasDependency: (name) => name in deps,
  };
}
