import { getI18n } from '@/i18n/server';
import { LanguageSwitch } from '@/components/language-switch';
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
    <main className="flex min-h-svh items-center justify-center px-4 py-10 short:items-start short:py-6">
      <div className="w-full max-w-sm">
        <h1 className="text-xl font-semibold tracking-tight">Zero-Trust Guard</h1>
        <p className="mb-6 mt-1 text-sm text-muted">{t.login.subtitle}</p>
        <div className="rounded-lg border border-line bg-surface p-5 shadow-sm sm:p-6">
          <LoginForm />
        </div>
        <p className="mt-4 text-xs text-muted">{t.login.noSignUp}</p>
        <LanguageSwitch />
      </div>
    </main>
  );
}
