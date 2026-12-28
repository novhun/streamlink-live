import type { LanguageCode } from '../types';

export type LangNamespace =
  | 'common'
  | 'menubar'
  | 'toolbar'
  | 'canvas'
  | 'scenes'
  | 'sources'
  | 'audio'
  | 'controls'
  | 'settings'
  | 'effects'
  | 'transform'
  | 'updates'
  | 'profiles';

export interface LocaleInfo {
  code: LanguageCode;
  name: string;
  nativeName: string;
  short: string;
}

export const LOCALES: readonly LocaleInfo[] = [
  { code: 'en', name: 'English', nativeName: 'English', short: 'EN' },
  { code: 'km', name: 'Khmer', nativeName: 'ខ្មែរ', short: 'KM' },
  { code: 'zh', name: 'Chinese', nativeName: '中文', short: 'ZH' },
  { code: 'lo', name: 'Lao', nativeName: 'ລາວ', short: 'LO' },
  { code: 'vi', name: 'Vietnamese', nativeName: 'Tiếng Việt', short: 'VI' },
];

type Dict = Record<string, string>;

// Eagerly load every per-page / per-modal JSON file under src/lang/<locale>/<namespace>.json
const modules = import.meta.glob<Dict>('./*/*.json', { eager: true, import: 'default' });

const CATALOG: Record<string, Record<string, Dict>> = {};
for (const [path, dict] of Object.entries(modules)) {
  const match = path.match(/^\.\/([^/]+)\/([^/]+)\.json$/);
  if (!match) continue;
  const [, locale, ns] = match;
  if (!locale || !ns) continue;
  CATALOG[locale] ??= {};
  CATALOG[locale][ns] = dict;
}

function interpolate(template: string, vars?: Record<string, string | number>): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, key: string) => (key in vars ? String(vars[key]) : `{${key}}`));
}

export function translate(
  language: LanguageCode,
  namespace: LangNamespace,
  key: string,
  vars?: Record<string, string | number>,
): string {
  const value = CATALOG[language]?.[namespace]?.[key] ?? CATALOG.en?.[namespace]?.[key] ?? key;
  return interpolate(value, vars);
}
