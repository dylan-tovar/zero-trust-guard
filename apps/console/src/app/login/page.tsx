import { getI18n } from '@/i18n/server';
import { LanguageSwitch } from '@/components/language-switch';
import { ShieldIcon } from '@/components/icons';
import { ThemeToggle } from '@/components/theme-toggle';
import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/dal';
import { LoginForm } from './login-form';

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getI18n()).t.login.title };
}

export default async function LoginPage() {
  if (await getSession()) redirect('/overview');
  const { t } = await getI18n();
  return (
    <main className="relative flex min-h-svh items-center justify-center overflow-hidden px-4 py-10 short:items-start short:py-6">
      {/* A faint grid that fades out: texture for the empty canvas, never content. */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[linear-gradient(var(--c-line)_1px,transparent_1px),linear-gradient(90deg,var(--c-line)_1px,transparent_1px)] bg-[size:3rem_3rem] opacity-40 [mask-image:radial-gradient(ellipse_at_center,black,transparent_70%)]" />
      <div className="absolute right-3 top-3 flex items-center gap-1">
        <LanguageSwitch />
        <ThemeToggle />
      </div>
      <div className="relative w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-4 grid size-12 place-items-center rounded-xl bg-brand-soft text-brand">
            <ShieldIcon width={26} height={26} />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">Zero-Trust Guard</h1>
          <p className="mt-1.5 text-sm text-muted">{t.login.subtitle}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-5 shadow-card sm:p-6">
          <LoginForm />
        </div>
        <p className="mt-4 text-center text-xs text-muted">{t.login.noSignUp}</p>
      </div>
    </main>
  );
}
