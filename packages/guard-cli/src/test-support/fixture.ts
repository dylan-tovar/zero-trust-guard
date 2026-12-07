import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach } from 'vitest';

const created: string[] = [];

/** Creates a throwaway project directory with the given files. Removed after each test. */
export async function makeProject(files: Record<string, string | object>): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'guard-cli-test-'));
  created.push(root);
  for (const [path, content] of Object.entries(files)) {
    const full = join(root, path);
    await mkdir(dirname(full), { recursive: true });
    await writeFile(full, typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  return root;
}

afterEach(async () => {
  for (const dir of created.splice(0)) await rm(dir, { recursive: true, force: true });
});

export const nestPackageJson = (extra: Record<string, unknown> = {}) => ({
  name: 'app',
  dependencies: {
    '@nestjs/common': '^11.0.0',
    '@nestjs/core': '^11.0.0',
    '@nestjs/platform-express': '^11.0.0',
  },
  ...extra,
});

/** Hash of every file under `root` (paths and contents), to prove a run changed nothing. */
export async function treeHash(root: string): Promise<string> {
  const { createHash } = await import('node:crypto');
  const { readdir, readFile } = await import('node:fs/promises');
  const hash = createHash('sha256');
  const walk = async (dir: string): Promise<void> => {
    for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else hash.update(full.slice(root.length)).update(await readFile(full));
    }
  };
  await walk(root);
  return hash.digest('hex');
}

export const STANDARD_APP_MODULE = `import { Module } from '@nestjs/common';
import { AppController } from './app.controller';

@Module({
  imports: [],
  controllers: [AppController],
})
export class AppModule {}
`;

/** A minimal NestJS project: enough for detection and the module patcher. */
export const nestProject = (extra: Record<string, string | object> = {}) => ({
  'package.json': nestPackageJson(),
  'pnpm-lock.yaml': '',
  '.gitignore': 'node_modules\n.env\n',
  'src/app.module.ts': STANDARD_APP_MODULE,
  ...extra,
});
