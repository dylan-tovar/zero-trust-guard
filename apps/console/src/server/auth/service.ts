import type { Pool } from 'pg';
import { dummyHash, hashPassword, verifyPassword } from '../security/password-hasher.ts';
import { newToken, safeEqual, sha256Hex } from '../security/tokens.ts';

export type Db = Pick<Pool, 'query'>;

export interface SessionSettings {
  readonly idleMinutes: number;
  readonly maxHours: number;
}

/** A sign-in is refused after this many failures for one username within the window... */
export const MAX_FAILURES_PER_USERNAME = 5;
/** ...or this many from one address, whichever username they tried. */
export const MAX_FAILURES_PER_IP = 20;
export const LOCK_WINDOW_MINUTES = 15;
export const MIN_PASSWORD_LENGTH = 12;

const USERNAME = /^[a-z0-9._-]{3,32}$/;

/** What the screens and actions know about the signed-in operator. */
export interface Session {
  readonly id: number;
  readonly operatorId: number;
  readonly username: string;
  /** Every form carries it and every action compares it: a page from another site cannot. */
  readonly csrfToken: string;
}

export type LoginResult =
  | { readonly ok: true; readonly token: string; readonly expiresAt: Date }
  | { readonly ok: false; readonly reason: 'invalid' | 'locked' };

/** Usernames are lowercase; this is the only place that decides what a valid one looks like. */
export function normalizeUsername(raw: string): string | null {
  const username = raw.trim().toLowerCase();
  return USERNAME.test(username) ? username : null;
}

async function isLocked(db: Db, username: string, ip: string): Promise<boolean> {
  // Failures count from the last success, so signing in correctly starts a clean slate.
  const { rows } = await db.query<{ by_username: number; by_ip: number }>(
    `SELECT
       (SELECT count(*)::int FROM console.login_attempts a
         WHERE a.username = $1 AND NOT a.succeeded AND a.at > now() - make_interval(mins => $3)
           AND a.at > COALESCE((SELECT max(at) FROM console.login_attempts WHERE username = $1 AND succeeded), '-infinity')) AS by_username,
       (SELECT count(*)::int FROM console.login_attempts a
         WHERE a.ip = $2 AND NOT a.succeeded AND a.at > now() - make_interval(mins => $3)
           AND a.at > COALESCE((SELECT max(at) FROM console.login_attempts WHERE ip = $2 AND succeeded), '-infinity')) AS by_ip`,
    [username, ip, LOCK_WINDOW_MINUTES],
  );
  return rows[0]!.by_username >= MAX_FAILURES_PER_USERNAME || rows[0]!.by_ip >= MAX_FAILURES_PER_IP;
}

const record = (db: Db, username: string, ip: string, succeeded: boolean) =>
  db.query('INSERT INTO console.login_attempts (username, ip, succeeded) VALUES ($1, $2, $3)', [username.slice(0, 64), ip.slice(0, 64), succeeded]);

/**
 * Checks a username and password and opens a session. A wrong username and a wrong password look the same
 * (same answer, same cost), and a locked username is refused without even checking the password.
 */
export async function login(
  db: Db,
  settings: SessionSettings,
  input: { username: string; password: string; ip: string; userAgent: string },
): Promise<LoginResult> {
  const username = normalizeUsername(input.username);
  const key = username ?? input.username.trim().toLowerCase();
  // Old rows are only useful inside the window and for the "since the last success" lookup; a day is plenty.
  await db.query("DELETE FROM console.login_attempts WHERE at < now() - interval '1 day'");

  const locked = await isLocked(db, key, input.ip);
  const { rows } = username
    ? await db.query<{ id: number; password_hash: string; active: boolean }>(
        'SELECT id, password_hash, active FROM console.operators WHERE username = $1',
        [username],
      )
    : { rows: [] };
  const operator = rows[0];
  // Always one hash check, against a real hash or the dummy one, so the time does not say whether the username exists.
  const matches = await verifyPassword(input.password, operator?.password_hash ?? (await dummyHash()));

  if (locked) {
    await record(db, key, input.ip, false);
    return { ok: false, reason: 'locked' };
  }
  if (!operator || !operator.active || !matches) {
    await record(db, key, input.ip, false);
    return { ok: false, reason: 'invalid' };
  }

  await record(db, key, input.ip, true);
  const { token, hash } = newToken();
  const csrf = newToken().token;
  const { rows: created } = await db.query<{ expires_at: Date }>(
    `INSERT INTO console.sessions (token_hash, operator_id, csrf_token, expires_at, ip, user_agent)
     VALUES ($1, $2, $3, now() + make_interval(hours => $4), $5, $6) RETURNING expires_at`,
    [hash, operator.id, csrf, settings.maxHours, input.ip.slice(0, 64), input.userAgent.slice(0, 256)],
  );
  return { ok: true, token, expiresAt: created[0]!.expires_at };
}

/**
 * The session behind a cookie value, or `null` when it does not exist, expired (idle or absolute), or its
 * operator was deactivated. A live session is renewed at most once a minute.
 */
export async function resolveSession(db: Db, settings: SessionSettings, token: string | undefined): Promise<Session | null> {
  if (!token || token.length > 128) return null;
  const { rows } = await db.query<{ id: number; operator_id: number; csrf_token: string; username: string }>(
    `SELECT s.id, s.operator_id, s.csrf_token, o.username
       FROM console.sessions s JOIN console.operators o ON o.id = s.operator_id
      WHERE s.token_hash = $1 AND o.active
        AND s.expires_at > now() AND s.last_seen_at > now() - make_interval(mins => $2)`,
    [sha256Hex(token), settings.idleMinutes],
  );
  const row = rows[0];
  if (!row) return null;
  await db.query("UPDATE console.sessions SET last_seen_at = now() WHERE id = $1 AND last_seen_at < now() - interval '1 minute'", [row.id]);
  return { id: row.id, operatorId: row.operator_id, username: row.username, csrfToken: row.csrf_token };
}

export async function logout(db: Db, token: string | undefined): Promise<void> {
  if (token) await db.query('DELETE FROM console.sessions WHERE token_hash = $1', [sha256Hex(token)]);
}

/** Whether a submitted CSRF token is the session's. */
export const csrfValid = (session: Session, submitted: unknown): boolean => typeof submitted === 'string' && safeEqual(session.csrfToken, submitted);

/** Creates an operator, or with `reset` changes the password of an existing one and ends all their sessions. */
export async function saveOperator(db: Db, username: string, password: string, options: { reset?: boolean } = {}): Promise<'created' | 'reset'> {
  const name = normalizeUsername(username);
  if (!name) throw new Error('username must have 3 to 32 characters: lowercase letters, digits, dot, dash or underscore');
  if (password.length < MIN_PASSWORD_LENGTH) throw new Error(`password must have at least ${MIN_PASSWORD_LENGTH} characters`);
  const hash = await hashPassword(password);
  if (options.reset) {
    const { rowCount } = await db.query('UPDATE console.operators SET password_hash = $2, active = true WHERE username = $1', [name, hash]);
    if (rowCount === 0) throw new Error(`there is no operator called ${name}`);
    await db.query('DELETE FROM console.sessions WHERE operator_id = (SELECT id FROM console.operators WHERE username = $1)', [name]);
    return 'reset';
  }
  try {
    await db.query('INSERT INTO console.operators (username, password_hash) VALUES ($1, $2)', [name, hash]);
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new Error(`${name} already exists (use --reset to change the password)`);
    throw error;
  }
  return 'created';
}
