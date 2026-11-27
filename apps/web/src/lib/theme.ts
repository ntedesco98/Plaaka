import type { ThemePreference } from '@plaaka/types';

export const THEME_COOKIE = 'plaaka_theme';

export function isThemePreference(v: unknown): v is ThemePreference {
  return v === 'system' || v === 'light' || v === 'dark';
}

/**
 * Applies a theme preference to <html>. "system" removes the attribute so the
 * prefers-color-scheme media query in the token CSS decides.
 * The preference is synced to the user's account once accounts exist (Phase 1).
 */
export function applyTheme(pref: ThemePreference): void {
  const root = document.documentElement;
  if (pref === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', pref);
  document.cookie = `${THEME_COOKIE}=${pref}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`;
}
