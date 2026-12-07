// Command: node scripts/create-operator.ts <username> [--reset]
// Creates an operator, or with --reset changes the password of an existing one and ends their sessions.
// The password is read from the terminal without echo, or from the first line of stdin when piped; never from an argument.
import { Pool } from 'pg';
import { saveOperator } from '../src/server/auth/service.ts';
import { validateEnv } from '../src/server/env.ts';

function readPassword(prompt: string): Promise<string> {
  if (!process.stdin.isTTY) {
    return new Promise((resolve) => {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => (data += chunk));
      process.stdin.on('end', () => resolve(data.split('\n')[0] ?? ''));
    });
  }
  return new Promise((resolve) => {
    process.stdout.write(prompt);
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (char: string) => {
      for (const c of char) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (c === '\u0003') process.exit(130);
        if (c === '\u007f') value = value.slice(0, -1);
        else value += c;
      }
    };
    process.stdin.on('data', onData);
  });
}

const [username, ...flags] = process.argv.slice(2);
if (!username || flags.some((f) => f !== '--reset')) {
  process.stderr.write('usage: node scripts/create-operator.ts <username> [--reset]\n');
  process.exit(2);
}

const env = validateEnv(process.env);
const password = await readPassword('Password (at least 12 characters): ');
if (process.stdin.isTTY && (await readPassword('Repeat it: ')) !== password) {
  process.stderr.write('The passwords do not match.\n');
  process.exit(1);
}

const pool = new Pool({ connectionString: env.DATABASE_URL });
try {
  const result = await saveOperator(pool, username, password, { reset: flags.includes('--reset') });
  process.stdout.write(`${JSON.stringify({ message: `operator ${result}`, username: username.trim().toLowerCase() })}\n`);
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await pool.end();
}
