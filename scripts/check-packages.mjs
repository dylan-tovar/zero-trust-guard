// Packs the publishable packages as npm would receive them and checks what is inside.
// Run it after `pnpm build`. Usage: node scripts/check-packages.mjs [output-dir]
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const COMMON = ['package.json', 'README.md', 'LICENSE', 'dist/index.js'];
// Per package, what its exports or its commands need at runtime.
const PACKAGES = {
  'packages/guard-sdk': [...COMMON, 'dist/client/index.js', 'dist/tokens/index.js'],
  'packages/guard-cli': [...COMMON, 'dist/templates/'],
};
const FORBIDDEN = /(^|\/)(\.env|\.npmrc|node_modules|src|test|test-support|__tests__)(\/|\.|$)|\.(spec|int-spec|test)\.|\.(pem|key)$|tsconfig|vitest/;

const keep = process.argv[2];
const out = keep ? resolve(keep) : mkdtempSync(join(tmpdir(), 'ztg-pack-'));
mkdirSync(out, { recursive: true });
const problems = [];

for (const [dir, required] of Object.entries(PACKAGES)) {
  const { name: packageName, version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  // The name npm gives the tarball, so a folder that already holds one is simply overwritten.
  const tarball = `${packageName.replace('@', '').replace('/', '-')}-${version}.tgz`;
  execFileSync('pnpm', ['pack', '--pack-destination', out], { cwd: dir, stdio: 'ignore' });
  const tar = (args) => execFileSync('tar', args, { encoding: 'utf8' });
  const files = tar(['-tzf', join(out, tarball)]).trim().split('\n').map((name) => name.replace(/^package\//, ''));
  const manifest = JSON.parse(tar(['-xzOf', join(out, tarball), 'package/package.json']));

  const has = (wanted) => (wanted.endsWith('/') ? files.some((name) => name.startsWith(wanted)) : files.includes(wanted));
  for (const name of required) if (!has(name)) problems.push(`${dir}: ${name} is missing`);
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
