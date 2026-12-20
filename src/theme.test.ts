import { beforeEach, describe, expect, it } from 'vitest';

import {
  THEME_PREFERENCE_KEY,
  applyTheme,
  getThemePreference,
  setThemePreference,
  resolveTheme,
  type ThemePreference,
} from './theme';

function storageFor(initial: ThemePreference | null = null) {
  let value = initial;
  return {
    getItem: (key: string) => key === THEME_PREFERENCE_KEY ? value : null,
    setItem: (key: string, next: string) => {
      if (key === THEME_PREFERENCE_KEY) value = next as ThemePreference;
    },
  };
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.removeProperty('color-scheme');
});

describe('theme preference', () => {
  it('defaults to system and validates persisted values', () => {
    expect(getThemePreference(storageFor())).toBe('system');
    expect(getThemePreference(storageFor('dark'))).toBe('dark');
  });

  it('persists and applies explicit preferences', () => {
    const storage = storageFor();
    setThemePreference('dark', storage);
    expect(getThemePreference(storage)).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('resolves explicit light and dark preferences', () => {
    expect(resolveTheme('light')).toBe('light');
    expect(resolveTheme('dark')).toBe('dark');
  });

  it('applies resolved themes and updates the PWA theme color', () => {
    document.head.innerHTML = '<meta name="theme-color" content="#2e4295">';
    expect(applyTheme('dark')).toBe('dark');
    expect(document.querySelector('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#111827',
    );
  });
});
