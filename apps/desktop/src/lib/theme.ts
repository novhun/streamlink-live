import type { ThemeMode } from '../types';

export type ResolvedTheme = 'dark' | 'light' | 'glass';

export function resolveTheme(theme: ThemeMode, prefersDark: boolean): ResolvedTheme {
  if (theme === 'system') return prefersDark ? 'dark' : 'light';
  return theme;
}
