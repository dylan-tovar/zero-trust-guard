'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { DayPicker } from 'react-day-picker';
import { enUS, es } from 'react-day-picker/locale';
import 'react-day-picker/style.css';
import { parseIsoDate, toIsoDate } from '@/lib/date';

function CalendarIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16" />
    </svg>
  );
}

/**
 * A date typed as yyyy-mm-dd, or picked from a calendar. The browser's own date control looks different in
 * every browser and cannot be styled, so this one is drawn here. It still submits a plain `name=yyyy-mm-dd`.
 */
export function DateField({
  label,
  name,
  defaultValue,
  lang,
  placeholder,
  chooseLabel,
  formatHint,
}: {
  label: string;
  name: string;
  defaultValue?: string | undefined;
  lang: 'en' | 'es';
  placeholder: string;
  chooseLabel: string;
  formatHint: string;
}) {
  const id = useId();
  const [text, setText] = useState(defaultValue ?? '');
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const selected = parseIsoDate(text);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent ? event.key === 'Escape' : !root.current?.contains(event.target as Node)) {
        setOpen(false);
        if (event instanceof KeyboardEvent) toggle.current?.focus();
      }
    };
    document.addEventListener('keydown', close);
    document.addEventListener('pointerdown', close);
    return () => {
      document.removeEventListener('keydown', close);
      document.removeEventListener('pointerdown', close);
    };
  }, [open]);

  return (
    <div ref={root} className="relative min-w-0 lg:flex-1">
      <label htmlFor={id} className="text-xs font-medium text-muted">
        {label}
      </label>
      <div className="relative mt-1.5">
        <input
          id={id}
          name={name}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          pattern="\d{4}-\d{2}-\d{2}"
          title={formatHint}
          placeholder={placeholder}
          value={text}
          onChange={(event) => setText(event.target.value)}
          className="block h-11 w-full rounded-md border border-line-strong bg-canvas pl-10 pr-3 text-sm text-ink transition-colors placeholder:text-muted/60 hover:border-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/30"
        />
        <button
          ref={toggle}
          type="button"
          aria-label={chooseLabel}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="absolute inset-y-0 left-0 grid w-10 place-items-center rounded-l-md text-muted transition-colors hover:text-ink"
        >
          <CalendarIcon />
        </button>
      </div>
      {open ? (
        <div role="dialog" aria-label={chooseLabel} className="absolute left-0 top-full z-20 mt-2 rounded-xl border border-line-strong bg-surface p-3 shadow-card">
          <DayPicker
            mode="single"
            selected={selected}
            defaultMonth={selected}
            onSelect={(day) => {
              setText(day ? toIsoDate(day) : '');
              setOpen(false);
              toggle.current?.focus();
            }}
            locale={lang === 'es' ? es : enUS}
            weekStartsOn={1}
            autoFocus
          />
        </div>
      ) : null}
    </div>
  );
}
