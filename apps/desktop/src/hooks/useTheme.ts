import { useEffect } from 'react';
import { resolveTheme, type ResolvedTheme } from '../lib/theme';
import { useStudioStore } from '../store/useStudioStore';

export { resolveTheme, type ResolvedTheme };

/** Applies the active theme mode (dark, light, system, liquid glass) and syncs with Electron. */
export function useTheme(): void {
  const theme = useStudioStore((state) => state.settings.ui.theme);
  const language = useStudioStore((state) => state.settings.ui.language);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    let timer = 0;
    const apply = (animate: boolean) => {
      const root = document.documentElement;
      const resolved = resolveTheme(theme, media.matches);
      if (animate && root.dataset.theme && root.dataset.theme !== resolved) {
        root.classList.add('theme-transition');
        clearTimeout(timer);
        timer = window.setTimeout(() => root.classList.remove('theme-transition'), 260);
      }
      root.dataset.theme = resolved;
      window.streamlink.setTheme(theme);
    };
    apply(true);
    const onChange = () => apply(true);
    media.addEventListener('change', onChange);
    return () => {
      clearTimeout(timer);
      media.removeEventListener('change', onChange);
    };
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
}
