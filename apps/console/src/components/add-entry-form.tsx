'use client';

import { useActionState, useId, useRef, useState, type ReactNode } from 'react';
import { allowAction, blockAction } from '@/app/(console)/actions';
import type { ActionState } from '@/app/(console)/action-state';
import { Result } from '@/components/action-form';
import { FIELD } from '@/components/field-class';
import { ChevronRightIcon } from '@/components/icons';
import { useI18n } from '@/i18n/client';

type Choice = 'trust' | 'block';
type Kind = 'ip' | 'session';

function Labeled({ label, htmlFor, className = '', children }: { label: string; htmlFor: string; className?: string; children: ReactNode }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <label htmlFor={htmlFor} className="text-xs font-medium text-muted">
        {label}
      </label>
      <div className="relative mt-1.5">{children}</div>
    </div>
  );
}

function Chevron() {
  return <ChevronRightIcon aria-hidden="true" width={16} height={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90 text-muted" />;
}

/**
 * Trust an address, or block a session or an address by hand, from one row. It is still a change in two steps:
 * "Add" checks the fields and opens the confirmation, which says what is about to happen and asks for the reason
 * that goes into the audit log. Only its own button sends anything.
 */
export function AddEntryForm({ csrf }: { csrf: string }) {
  const { t } = useI18n();
  const a = t.allowlist;
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [choice, setChoice] = useState<Choice>('trust');
  const [kind, setKind] = useState<Kind>('ip');
  // The answer the engine had when the confirmation opened: a newer successful one means it went through.
  const [openedAt, setOpenedAt] = useState<ActionState | null>(null);
  const [allowState, allow, allowPending] = useActionState<ActionState, FormData>(allowAction, {});
  const [blockState, block, blockPending] = useActionState<ActionState, FormData>(blockAction, {});
  const trust = choice === 'trust';
  const state = trust ? allowState : blockState;
  const pending = trust ? allowPending : blockPending;
  const control = `${FIELD} mt-0 h-11 py-0`;
  // Once the change went through, the confirmation has done its job; after an error it stays, with the reason typed.
  const confirming = openedAt !== null && !(state !== openedAt && state.message !== undefined);

  return (
    <form ref={form} action={trust ? allow : block} className="mt-4">
      <input type="hidden" name="csrf" value={csrf} />
      {/* Changing any field takes the confirmation back: what it says would no longer be what is sent. */}
      <div onChange={() => setOpenedAt(null)} className="grid gap-3 sm:grid-cols-2 lg:flex lg:items-end">
        <Labeled label={a.form.action} htmlFor={`${id}-action`} className="lg:w-44">
          <select id={`${id}-action`} value={choice} onChange={(event) => {
              const next = event.target.value as Choice;
              setChoice(next);
              // Only addresses can be trusted.
              if (next === 'trust') setKind('ip');
            }}
            className={`${control} appearance-none pr-9`}
          >
            <option value="trust">{a.form.trust}</option>
            <option value="block">{a.form.block}</option>
          </select>
          <Chevron />
        </Labeled>
        <Labeled label={a.whatKind} htmlFor={`${id}-kind`} className="lg:w-44">
          <select
            id={`${id}-kind`}
            name="kind"
            value={kind}
            onChange={(event) => {
              const next = event.target.value as Kind;
              setKind(next);
              // Only addresses can be trusted, so asking for a session means blocking it.
              if (next === 'session') setChoice('block');
            }}
            className={`${control} appearance-none pr-9`}
          >
            <option value="ip">{t.common.address}</option>
            <option value="session">{t.common.session}</option>
          </select>
          <Chevron />
        </Labeled>
        <Labeled label={a.form.value} htmlFor={`${id}-value`} className="sm:col-span-2 lg:flex-1">
          <input
            id={`${id}-value`}
            name={trust ? 'ip' : 'value'}
            required
            maxLength={trust ? 45 : 200}
            autoComplete="off"
            spellCheck={false}
            placeholder={kind === 'session' ? t.common.sessionId : '198.51.100.7'}
            className={control}
          />
        </Labeled>
        <Labeled label={a.form.hours} htmlFor={`${id}-hours`} className="lg:w-56">
          <input
            id={`${id}-hours`}
            name="ttlHours"
            inputMode="numeric"
            maxLength={3}
            disabled={trust}
            placeholder={a.form.hoursPlaceholder}
            className={`${control} disabled:opacity-60`}
          />
        </Labeled>
        <button
          type="button"
          aria-expanded={confirming}
          onClick={() => {
            if (form.current?.reportValidity()) setOpenedAt(state);
          }}
          className="h-11 rounded-lg bg-brand px-6 text-sm font-semibold text-on-brand transition-colors hover:bg-brand-strong sm:col-span-2 lg:col-span-1"
        >
          + {a.form.add}
        </button>
      </div>

      {confirming ? (
        <div className="mt-4 max-w-2xl space-y-3 rounded-xl border border-line-strong bg-raised p-4">
          <p className="text-sm">{trust ? a.trustSummary : a.blockSummary}</p>
          <div>
            <label htmlFor={`${id}-reason`} className="text-xs font-medium text-muted">
              {t.common.reason}
            </label>
            <textarea
              id={`${id}-reason`}
              name="reason"
              required
              maxLength={500}
              rows={2}
              autoFocus
              className="mt-1.5 block w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
            />
          </div>
          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={pending}
              className={`min-h-11 rounded-md px-5 text-sm font-semibold disabled:opacity-60 ${trust ? 'bg-brand text-on-brand hover:bg-brand-strong' : 'bg-danger text-canvas hover:opacity-90'}`}
            >
              {pending ? t.common.working : trust ? a.trustConfirm : a.blockConfirm}
            </button>
            <button type="button" onClick={() => setOpenedAt(null)} className="min-h-11 rounded-md px-4 text-sm font-medium text-muted transition-colors hover:text-ink">
              {a.form.cancel}
            </button>
          </div>
        </div>
      ) : null}
      <div className="mt-3 empty:hidden">
        <Result state={state} />
      </div>
    </form>
  );
}
