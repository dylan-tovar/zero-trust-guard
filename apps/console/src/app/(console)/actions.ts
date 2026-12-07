'use server';

import { revalidatePath } from 'next/cache';
import { authorizeAction, CsrfError } from '@/server/auth/dal';
import { engine, EngineError, type Actor } from '@/server/engine/client';
import { field, InputError, parseIp, parsePolicyForm, parseReason, parseTarget, parseTtl, samePolicy } from '@/server/operations';
import type { ActionState } from './action-state';

/**
 * Every action goes through here, in this order: who is signed in and is the form theirs (CSRF), what did they
 * write (and why), then the engine. The operator is the one in the session; a field named `operator` in the
 * form is never read.
 */
async function run(form: FormData, work: (actor: Actor) => Promise<ActionState>, refresh: readonly string[]): Promise<ActionState> {
  let operator: string;
  try {
    operator = (await authorizeAction(form)).username;
  } catch (error) {
    if (error instanceof CsrfError) return { error: 'This form is out of date. Reload the page and try again.' };
    throw error; // includes the redirect to /login
  }
  try {
    const result = await work({ operator, reason: parseReason(form) });
    for (const path of refresh) revalidatePath(path);
    return result;
  } catch (error) {
    if (error instanceof InputError) return { error: error.message };
    if (error instanceof EngineError) {
      if (error.kind === 'conflict' && error.activeVersion !== undefined) {
        return { error: `Someone published version ${error.activeVersion} while you were editing. Reload to see it, then make your change again.` };
      }
      return { error: error.problems.length > 0 ? `${error.message} ${error.problems.join('; ')}` : error.message };
    }
    throw error;
  }
}

export async function unblockAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const target = parseTarget(form);
    await engine.unblock(target, actor);
    return { message: target.kind === 'session' ? 'Session released. Its next request is no longer refused for the block.' : 'Address unblocked.' };
  }, ['/blocks', '/incidents']);
}

export async function blockAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const target = parseTarget(form);
    const ttlSeconds = parseTtl(form);
    await engine.block({ ...target, ...(ttlSeconds !== undefined && { ttlSeconds }) }, actor);
    return { message: `${target.kind === 'ip' ? 'Address' : 'Session'} blocked.` };
  }, ['/blocks', '/allowlist']);
}

export async function allowAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    await engine.allow(parseIp(form), actor);
    return { message: 'Address trusted. The engine counts its events but no longer punishes it.' };
  }, ['/allowlist', '/policies']);
}

export async function disallowAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    await engine.disallow(parseIp(form), actor);
    return { message: 'Address removed from the allowlist.' };
  }, ['/allowlist', '/policies']);
}

export async function publishPolicyAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const baseVersion = Number(field(form, 'baseVersion'));
    if (!Number.isInteger(baseVersion) || baseVersion < 1) return { error: 'This form is out of date. Reload the page and try again.' };
    const [active] = (await engine.policies({ limit: 1 })).items;
    if (!active || active.version !== baseVersion) {
      return { error: `Someone published version ${active?.version ?? '?'} while you were editing. Reload to see it, then make your change again.` };
    }
    const content = parsePolicyForm(form, active);
    if (samePolicy(content, active)) return { error: 'Nothing changed: those are the settings already in force.' };
    const created = await engine.publishPolicy(content, baseVersion, actor);
    return { message: `Version ${created.version} published. The engine uses it now.` };
  }, ['/policies', '/allowlist']);
}

export async function verifyAuditAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const report = await engine.verifyAudit(actor);
    return { report, message: report.ok ? 'The chain is intact.' : 'The chain is broken.' };
  }, ['/audit']);
}
