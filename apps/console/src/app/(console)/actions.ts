'use server';

import { revalidatePath } from 'next/cache';
import { translateError } from '@/i18n';
import { getI18n } from '@/i18n/server';
import { authorizeAction, CsrfError } from '@/server/auth/dal';
import { engine, EngineError, type Actor } from '@/server/engine/client';
import { field, InputError, parseIp, parsePolicyForm, parseReason, parseReleaseTarget, parseTarget, parseTtl, samePolicy } from '@/server/operations';
import type { ActionState } from './action-state';

/**
 * Every action goes through here, in this order: who is signed in and is the form theirs (CSRF), what did they
 * write (and why), then the engine. The operator is the one in the session; a field named `operator` in the
 * form is never read.
 */
async function run(form: FormData, work: (actor: Actor) => Promise<ActionState>, refresh: readonly string[]): Promise<ActionState> {
  const result = await attempt(form, work, refresh);
  if (!result.error) return result;
  const { lang } = await getI18n();
  return { ...result, error: translateError(result.error, lang) };
}

async function attempt(form: FormData, work: (actor: Actor) => Promise<ActionState>, refresh: readonly string[]): Promise<ActionState> {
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
    const target = parseReleaseTarget(form);
    await engine.unblock(target, actor);
    const { t } = await getI18n();
    const done = { session: t.done.sessionReleased, ip: t.done.addressUnblocked, user: t.done.restrictionLifted };
    return { message: done[target.kind] };
  }, ['/blocks', '/incidents']);
}

export async function blockAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const target = parseTarget(form);
    const ttlSeconds = parseTtl(form);
    await engine.block({ ...target, ...(ttlSeconds !== undefined && { ttlSeconds }) }, actor);
    const { t } = await getI18n();
    return { message: target.kind === 'ip' ? t.done.addressBlocked : t.done.sessionBlocked };
  }, ['/blocks', '/allowlist']);
}

export async function allowAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    await engine.allow(parseIp(form), actor);
    return { message: (await getI18n()).t.done.trusted };
  }, ['/allowlist', '/policies']);
}

export async function disallowAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    await engine.disallow(parseIp(form), actor);
    return { message: (await getI18n()).t.done.removed };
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
    return { message: (await getI18n()).t.done.published(created.version) };
  }, ['/policies', '/allowlist']);
}

export async function verifyAuditAction(_previous: ActionState, form: FormData): Promise<ActionState> {
  return run(form, async (actor) => {
    const report = await engine.verifyAudit(actor);
    const { t } = await getI18n();
    return { report, message: report.ok ? t.done.intact : t.done.broken };
  }, ['/audit']);
}
