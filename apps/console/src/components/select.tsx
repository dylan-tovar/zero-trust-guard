'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { CheckIcon, ChevronRightIcon } from '@/components/icons';
import { FIELD } from '@/components/field-class';
import { matchPrefix } from '@/lib/select';

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

/**
 * A drop-down drawn here instead of the browser's own, which cannot be styled and looks different everywhere.
 * It follows the "select-only combobox" pattern: the button keeps focus, the arrows move through the list,
 * letters jump to an option, Enter or Space picks, Escape closes. The value travels in a hidden input, so it
 * works inside any form, with or without a controlled value.
 */
export function Select({
  id,
  name,
  options,
  value,
  defaultValue,
  onChange,
  disabled = false,
}: {
  id: string;
  name?: string;
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  disabled?: boolean;
}) {
  const listId = useId();
  const [own, setOwn] = useState(defaultValue ?? options[0]?.value ?? '');
  const current = value ?? own;
  const selected = Math.max(0, options.findIndex((o) => o.value === current));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(selected);
  const root = useRef<HTMLDivElement>(null);
  const typed = useRef({ text: '', at: 0 });
  const optionId = (index: number) => `${listId}-${index}`;

  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const show = () => {
    setActive(selected);
    setOpen(true);
  };
  const choose = (index: number) => {
    const option = options[index];
    if (option) {
      setOwn(option.value);
      if (option.value !== current) onChange?.(option.value);
    }
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    const move = (to: number) => {
      event.preventDefault();
      if (!open) {
        setActive(to);
        setOpen(true);
      } else setActive(Math.min(last, Math.max(0, to)));
    };
    switch (event.key) {
      case 'ArrowDown':
        return move(open ? active + 1 : selected);
      case 'ArrowUp':
        return move(open ? active - 1 : selected);
      case 'Home':
        return move(0);
      case 'End':
        return move(last);
      case 'Enter':
      case ' ':
        event.preventDefault();
        return open ? choose(active) : show();
      case 'Escape':
        if (open) {
          event.preventDefault();
          setOpen(false);
        }
        return;
      case 'Tab':
        setOpen(false);
        return;
      default: {
        if (event.key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey) return;
        const now = Date.now();
        const text = now - typed.current.at > 700 ? event.key : typed.current.text + event.key;
        typed.current = { text, at: now };
        const found = matchPrefix(options.map((o) => o.label), text, text.length > 1 ? (open ? active : selected) - 1 : open ? active : selected);
        if (found >= 0) move(found);
      }
    }
  };

  return (
    <div ref={root} className="relative">
      {name ? <input type="hidden" name={name} value={current} disabled={disabled} /> : null}
      <button
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? optionId(active) : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
        className={`${FIELD} mt-0 flex h-11 items-center py-0 pr-9 text-left disabled:opacity-60 ${open ? 'border-brand ring-2 ring-brand/30' : ''}`}
      >
        <span className="min-w-0 truncate">{options[selected]?.label}</span>
      </button>
      <ChevronRightIcon
        aria-hidden="true"
        width={16}
        height={16}
        className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted transition-transform ${open ? '-rotate-90' : 'rotate-90'}`}
      />
      {open ? (
        <ul id={listId} role="listbox" tabIndex={-1} className="absolute left-0 top-full z-30 mt-1.5 max-h-64 w-full min-w-40 overflow-auto rounded-xl border border-line-strong bg-surface p-1 shadow-card">
          {options.map((option, index) => (
            <li
              key={option.value}
              id={optionId(index)}
              role="option"
              aria-selected={index === selected}
              onPointerEnter={() => setActive(index)}
              onClick={() => choose(index)}
              className={`flex min-h-10 cursor-pointer items-center justify-between gap-3 rounded-lg px-3 text-sm ${index === active ? 'bg-raised' : ''} ${index === selected ? 'font-medium text-brand' : ''}`}
            >
              <span className="min-w-0 truncate">{option.label}</span>
              {index === selected ? <CheckIcon aria-hidden="true" width={16} height={16} /> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
