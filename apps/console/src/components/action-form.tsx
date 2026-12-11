'use client';

import { useActionState, useId, type ReactNode } from 'react';
import { useI18n } from '@/i18n/client';
import type { ActionState } from '@/app/(console)/action-state';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

const TONES = {
  neutral: 'bg-brand text-on-brand hover:bg-brand-strong',
  danger: 'bg-danger text-canvas hover:opacity-90',
} as const;

/**
 * A change in two steps, without a browser dialog. The first step is a button that opens the form; the
 * second shows what is about to happen, asks for the reason, and only its own button sends anything.
 * It is a `<details>`, so it also works before the page's scripts have loaded.
 */
export function ActionForm({
  action,
  csrf,
  hidden = {},
  trigger,
  summary,
  confirm,
  tone = 'neutral',
  primary = false,
  children,
}: {
  action: Action;
  csrf: string;
  hidden?: Record<string, string>;
  trigger: string;
  /** What is about to happen, in words, shown before the operator confirms. */
  summary: ReactNode;
  confirm: string;
  tone?: keyof typeof TONES;
  /** A full-width filled trigger, for the one main action of a card. */
  primary?: boolean;
  /** Extra inputs between the summary and the reason. */
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  const reasonId = useId();
  const { t } = useI18n();
  return (
    <details className="group min-w-0">
      <summary className={`inline-flex min-h-11 cursor-pointer list-none items-center rounded-md border px-4 text-sm transition-colors [&::-webkit-details-marker]:hidden ${primary ? "w-full justify-center border-transparent bg-brand font-semibold text-on-brand hover:bg-brand-strong" : "border-line-strong bg-raised font-medium hover:border-brand hover:text-brand group-open:border-brand group-open:text-brand"}`}>
        {trigger}
      </summary>
      <form action={formAction} className="mt-2 max-w-xl space-y-3 rounded-xl border border-line-strong bg-raised p-4">
        <input type="hidden" name="csrf" value={csrf} />
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div className="text-sm">{summary}</div>
        {children}
        <div>
          <label className="text-xs font-medium text-muted" htmlFor={reasonId}>
            {t.common.reason}
          </label>
          <textarea
            id={reasonId}
            name="reason"
            required
            maxLength={500}
            rows={2}
            className="mt-1.5 block w-full rounded-md border border-line-strong bg-canvas px-3 py-2 text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
          />
        </div>
        <button type="submit" disabled={pending} className={`min-h-11 rounded-md px-4 text-sm font-semibold disabled:opacity-60 ${TONES[tone]}`}>
          {pending ? t.common.working : confirm}
        </button>
        <Result state={state} />
      </form>
    </details>
  );
}

function Result({ state }: { state: ActionState }) {
  const { t } = useI18n();
  if (state.error) {
    return (
      <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
        {state.error}
      </p>
    );
  }
  if (!state.message) return null;
  const broken = state.report && !state.report.ok;
  return (
    <div role="status" className={`rounded-md border px-3 py-2 text-sm ${broken ? 'border-danger/30 bg-danger-soft text-danger' : 'border-ok/30 bg-ok-soft text-ok'}`}>
      <p className="font-medium">{state.message}</p>
      {state.report ? (
        <>
          <p className="mt-1">
            {t.common.checked(state.report.records, state.report.anchors)}
          </p>
          {state.report.failures.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5">
              {state.report.failures.slice(0, 50).map((f, i) => (
                <li key={`${f.seq}-${i}`}>
                  {t.common.record(f.seq)}: {f.message}
                </li>
              ))}
            </ul>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
