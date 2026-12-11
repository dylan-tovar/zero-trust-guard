export const THEMES = ['dark', 'light'] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_COOKIE = 'ztg_theme';
export const DEFAULT_THEME: Theme = 'dark';

export const parseTheme = (value: string | undefined): Theme => THEMES.find((theme) => theme === value) ?? DEFAULT_THEME;
