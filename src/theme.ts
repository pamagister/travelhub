export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_PREFERENCE_KEY = 'travelhub:theme';

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getThemePreference(
  storage: StorageLike | null = defaultStorage(),
): ThemePreference {
  try {
    const stored = storage?.getItem(THEME_PREFERENCE_KEY);
    return stored === 'light' || stored === 'dark' || stored === 'system'
      ? stored
      : 'system';
  } catch {
    return 'system';
  }
}

export function setThemePreference(
  preference: ThemePreference,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(THEME_PREFERENCE_KEY, preference);
  } catch {
    // Theme preference is optional when storage is blocked.
  }
  applyTheme(preference);
}

export function resolveTheme(
  preference: ThemePreference = getThemePreference(),
): ResolvedTheme {
  if (preference === 'light') return 'light';
  if (preference === 'dark') return 'dark';
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

export function applyTheme(
  preference: ThemePreference = getThemePreference(),
): ResolvedTheme {
  const resolved = resolveTheme(preference);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = resolved;
    document.documentElement.style.colorScheme = resolved;
    const themeColor = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    );
    if (themeColor) {
      themeColor.content = resolved === 'dark' ? '#111827' : '#2e4295';
    }
  }
  return resolved;
}

let systemThemeListenerAttached = false;

export function initializeTheme(): void {
  applyTheme();
  if (
    systemThemeListenerAttached
    || typeof window === 'undefined'
    || typeof window.matchMedia !== 'function'
  ) {
    return;
  }
  systemThemeListenerAttached = true;
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  const listener = () => {
    if (getThemePreference() === 'system') {
      applyTheme('system');
    }
  };
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', listener);
  } else if (typeof media.addListener === 'function') {
    media.addListener(listener);
  }
}
