import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getSession } from '@/server/auth/dal';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage() {
  if (await getSession()) redirect('/incidents');
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-10 short:items-start short:py-6">
      <div className="w-full max-w-sm">
        <h1 className="text-xl font-semibold tracking-tight">Zero-Trust Guard</h1>
        <p className="mb-6 mt-1 text-sm text-muted">Sign in to the console.</p>
        <div className="rounded-lg border border-line bg-surface p-5 shadow-sm sm:p-6">
          <LoginForm />
        </div>
        <p className="mt-4 text-xs text-muted">Operators are created by an administrator. There is no sign-up.</p>
      </div>
    </main>
  );
}
