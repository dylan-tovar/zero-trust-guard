// Packs the publishable packages as npm would receive them and checks what is inside.
// Run it after `pnpm build`. Usage: node scripts/check-packages.mjs [output-dir]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const PACKAGES = ['packages/guard-sdk', 'packages/guard-cli'];
const REQUIRED = ['package.json', 'README.md', 'LICENSE', 'dist/index.js'];
const FORBIDDEN = /(^|\/)(\.env|node_modules|src|test|test-support)(\/|\.|$)|\.(spec|int-spec)\.|tsconfig|vitest/;

const keep = process.argv[2];
const out = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'ztg-pack-'));
mkdirSync(out, { recursive: true });
const problems = [];

for (const dir of PACKAGES) {
  const before = new Set(readdirSync(out));
  execFileSync('pnpm', ['pack', '--pack-destination', out], { cwd: dir, stdio: 'ignore' });
  const tarball = readdirSync(out).find((name) => name.endsWith('.tgz') && !before.has(name));
  const tar = (args) => execFileSync('tar', args, { encoding: 'utf8' });
  const files = tar(['-tzf', join(out, tarball)]).trim().split('\n').map((name) => name.replace(/^package\//, ''));
  const manifest = JSON.parse(tar(['-xzOf', join(out, tarball), 'package/package.json']));

  for (const name of REQUIRED) if (!files.includes(name)) problems.push(`${dir}: ${name} is missing`);
  for (const name of files) if (FORBIDDEN.test(name)) problems.push(`${dir}: ${name} must not be published`);
  for (const field of ['license', 'repository']) if (!manifest[field]) problems.push(`${dir}: package.json has no ${field}`);
  if (JSON.stringify(manifest).includes('workspace:')) problems.push(`${dir}: a workspace: dependency would be published`);
  console.log(`${tarball}: ${files.length} files`);
}

if (!keep) rmSync(out, { recursive: true, force: true });
if (problems.length > 0) {
  console.error(problems.join('\n'));
  process.exit(1);
}
