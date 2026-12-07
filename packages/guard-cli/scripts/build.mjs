// Clean build: compile, copy the EJS templates next to the code, make the bin executable.
import { execFileSync } from 'node:child_process';
import { chmodSync, cpSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
execFileSync('tsc', ['-p', 'tsconfig.json'], { stdio: 'inherit' });
cpSync('src/templates', 'dist/templates', { recursive: true });
chmodSync('dist/index.js', 0o755);
