'use client';

import { useActionState, useId, type ReactNode } from 'react';
import { useI18n } from '@/i18n/client';
import type { ActionState } from '@/app/(console)/action-state';

type Action = (previous: ActionState, form: FormData) => Promise<ActionState>;

const TRIGGERS = {
  default: 'min-h-11 rounded-md border-line-strong bg-raised px-4 font-medium hover:border-brand hover:text-brand group-open:border-brand group-open:text-brand',
  primary: 'min-h-11 w-full justify-center rounded-md border-transparent bg-brand px-4 font-semibold text-on-brand hover:bg-brand-strong',
  header: 'min-h-11 gap-2 rounded-lg border-transparent bg-brand px-4 font-semibold text-on-brand hover:bg-brand-strong',
  wide: 'min-h-11 gap-2 rounded-lg border-line-strong px-4 font-medium hover:border-brand hover:text-brand group-open:border-brand group-open:text-brand',
  row: 'min-h-10 rounded-lg border-line-strong px-4 font-medium hover:border-brand hover:text-brand group-open:border-brand group-open:text-brand',
} as const;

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
  variant = 'default',
  children,
}: {
  action: Action;
  csrf: string;
  hidden?: Record<string, string>;
  trigger: ReactNode;
  /** What is about to happen, in words, shown before the operator confirms. */
  summary: ReactNode;
  confirm: string;
  tone?: keyof typeof TONES;
  /** `primary`: a full-width filled trigger for the one main action of a card. `row`: a compact trigger whose panel floats under it, for table rows. */
  variant?: 'default' | 'primary' | 'row' | 'wide' | 'header';
  /** Extra inputs between the summary and the reason. */
  children?: ReactNode;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(action, {});
  const reasonId = useId();
  const { t } = useI18n();
  return (
    <details className={`group min-w-0 ${variant === 'row' || variant === 'header' ? 'relative' : ''}`}>
      <summary className={`inline-flex cursor-pointer list-none items-center border text-sm transition-colors [&::-webkit-details-marker]:hidden ${TRIGGERS[variant]}`}>
        {trigger}
      </summary>
      <form action={formAction} className={`space-y-3 rounded-xl border border-line-strong bg-raised p-4 ${variant === 'row' || variant === 'header' ? 'absolute right-0 top-full z-20 mt-2 w-[min(26rem,calc(100vw-3rem))] shadow-card' : variant === 'wide' ? 'mt-3 w-full' : 'mt-2 max-w-xl'}`}>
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

export function Result({ state }: { state: ActionState }) {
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
