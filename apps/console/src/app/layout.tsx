import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Zero-Trust Guard console', template: '%s · Zero-Trust Guard' },
  description: 'Review incidents, lift blocks, edit policies and verify the audit chain.',
  // An internal tool: nothing here should be indexed.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page renders per request: the Content-Security-Policy nonce is made by the proxy for each one.
  await connection();
  return (
    <html lang="en">
      <body className="min-h-svh">{children}</body>
    </html>
  );
}
