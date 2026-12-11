'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { searchTarget } from '@/lib/search';

/** Looks up a session or an address in the incidents. Ctrl K (or ⌘K) jumps to it from anywhere. */
export function SearchBox({ label, placeholder }: { label: string; placeholder: string }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <form
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const target = searchTarget(input.current?.value ?? '');
        if (target) router.push(target);
      }}
      className="relative w-full max-w-sm"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input
        ref={input}
        type="search"
        name="q"
        aria-label={label}
        placeholder={placeholder}
        autoComplete="off"
        maxLength={200}
        className="h-10 w-full rounded-lg border border-line bg-transparent pl-9 pr-16 text-sm placeholder:text-muted focus-visible:outline-brand"
      />
      <kbd aria-hidden="true" className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded border border-line-strong px-1.5 py-0.5 font-mono text-[0.6875rem] text-muted">
        Ctrl K
      </kbd>
    </form>
  );
}
