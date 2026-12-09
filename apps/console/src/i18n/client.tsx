'use client';

import { createContext, useContext, type ReactNode } from 'react';
import { dictionaries, type Lang } from './index';

const LangContext = createContext<Lang>('en');

export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext value={lang}>{children}</LangContext>;
}

/** The words for client components. The dictionaries hold functions, so they cannot be passed as props. */
export function useI18n() {
  const lang = useContext(LangContext);
  return { lang, t: dictionaries[lang] };
}
