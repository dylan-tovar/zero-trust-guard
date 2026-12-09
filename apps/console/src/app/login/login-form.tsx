'use client';

import { useActionState } from 'react';
import { useI18n } from '@/i18n/client';
import { loginAction, type LoginState } from './actions';

const input =
  'mt-1 block min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink placeholder:text-muted/60 focus:border-brand';

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  const { t } = useI18n();
  return (
    <form action={action} className="space-y-4">
      <div>
        <label htmlFor="username" className="text-sm font-medium">
          {t.login.username}
        </label>
        <input id="username" name="username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={64} className={input} />
      </div>
      <div>
        <label htmlFor="password" className="text-sm font-medium">
          {t.login.password}
        </label>
        <input id="password" name="password" type="password" autoComplete="current-password" required maxLength={1024} className={input} />
      </div>
      {state.error ? (
        <p role="alert" className="rounded-md border border-danger/30 bg-danger-soft px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 w-full rounded-md bg-brand px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-strong disabled:opacity-60"
      >
        {pending ? t.login.pending : t.login.submit}
      </button>
    </form>
  );
}
