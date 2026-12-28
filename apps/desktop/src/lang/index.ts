import { useStudioStore } from '../store/useStudioStore';
import { type LangNamespace, LOCALES, translate, type LocaleInfo } from './core';

export { LOCALES, translate, type LangNamespace, type LocaleInfo };

/** React hook returning a translator bound to one page/modal JSON file (`src/lang/<lang>/<namespace>.json`). */
export function useT(namespace: LangNamespace) {
  const language = useStudioStore((state) => state.settings.ui.language);
  return (key: string, vars?: Record<string, string | number>) => translate(language, namespace, key, vars);
}

/** Non-hook helper using the currently active UI language. */
export function t(namespace: LangNamespace, key: string, vars?: Record<string, string | number>): string {
  const language = useStudioStore.getState().settings.ui.language;
  return translate(language, namespace, key, vars);
}
