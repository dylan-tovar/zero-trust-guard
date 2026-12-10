import { describe, expect, it } from 'vitest';
import { dictionaries, formatDuration, parseLang, translateError } from './index';

describe('languages', () => {
  it('falls back to English for anything but a known language', () => {
    expect(parseLang('es')).toBe('es');
    for (const value of [undefined, '', 'fr', '__proto__']) expect(parseLang(value)).toBe('en');
  });

  it('writes durations in each language', () => {
    expect(formatDuration(60, 'en')).toBe('1 minute');
    expect(formatDuration(604_800, 'es')).toBe('7 días');
  });

  it('translates the messages the server writes, and leaves unknown text alone', () => {
    expect(translateError('Wrong username or password.', 'es')).toBe('Usuario o contraseña incorrectos.');
    expect(translateError('Write the address.', 'en')).toBe('Write the address.');
    expect(translateError('something new', 'es')).toBe('something new');
  });

  it('names the lab button as the lab labels it in each language', () => {
    expect(dictionaries.en.incidents.how).toContain('"Replay a request"');
    expect(dictionaries.es.incidents.how).toContain('"Repetir una petición"');
  });

  it('has the same entries in both languages', () => {
    const shape = (value: object): unknown =>
      Object.fromEntries(Object.entries(value).map(([k, v]) => [k, v && typeof v === 'object' ? shape(v) : typeof v]));
    expect(shape(dictionaries.es)).toEqual(shape(dictionaries.en));
  });
});

describe('the address rule summary', () => {
  it('counts sessions when the share check is off, as the engine does', () => {
    expect(dictionaries.en.policies.addressRule(3, '1 h', 0)).toBe('3 blocked sessions in 1 h');
    expect(dictionaries.es.policies.addressRule(3, '1 h', 0)).toBe('3 sesiones bloqueadas en 1 h');
  });

  it('counts users and names the share when the check is on', () => {
    expect(dictionaries.en.policies.addressRule(3, '1 h', 50)).toBe('3 blocked users in 1 h, if they are at least 50% of its users');
    expect(dictionaries.es.policies.addressRule(3, '1 h', 50)).toBe('3 usuarios bloqueados en 1 h, si son al menos el 50 % de sus usuarios');
  });
});
