import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const COST = 32_768; // N = 2^15
const BLOCK_SIZE = 8;
const PARALLELISM = 1;
const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const MAX_COST = 2 ** 17;
const MAX_BLOCK_SIZE = 16;
const MAX_PARALLELISM = 4;

function derive(password: string, salt: Buffer, cost: number, blockSize: number, parallelism: number, length: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // maxmem must exceed 128 * N * r bytes (32 MiB at the default cost).
    const maxmem = 256 * cost * blockSize;
    scrypt(password.normalize('NFKC'), salt, length, { N: cost, r: blockSize, p: parallelism, maxmem }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

/**
 * Hashes a password with scrypt from `node:crypto`: memory-hard, no native build step. The parameters travel
 * inside the stored string, so the cost can be raised later without breaking existing hashes.
 *
 * Format: `scrypt$N=32768,r=8,p=1$<salt base64>$<hash base64>`
 */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LENGTH);
  const key = await derive(password, salt, COST, BLOCK_SIZE, PARALLELISM, KEY_LENGTH);
  return `scrypt$N=${COST},r=${BLOCK_SIZE},p=${PARALLELISM}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, params, salt, hash] = stored.split('$');
  const match = /^N=(\d+),r=(\d+),p=(\d+)$/.exec(params ?? '');
  if (scheme !== 'scrypt' || !match || !salt || !hash) return false;
  // The parameters come from storage; cap them so a tampered row cannot ask for gigabytes.
  if (Number(match[1]) > MAX_COST || Number(match[2]) > MAX_BLOCK_SIZE || Number(match[3]) > MAX_PARALLELISM) return false;
  const expected = Buffer.from(hash, 'base64');
  try {
    const key = await derive(password, Buffer.from(salt, 'base64'), Number(match[1]), Number(match[2]), Number(match[3]), expected.length);
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

let dummy: Promise<string> | undefined;

/**
 * A hash nobody knows the password of. Checking a login against it when the username does not exist makes
 * a wrong username cost the same time as a wrong password, so timing does not reveal who has an account.
 */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(16).toString('hex'));
  return dummy;
}
