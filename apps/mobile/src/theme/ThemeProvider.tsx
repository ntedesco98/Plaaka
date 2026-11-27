import { colors, resolveTheme, type ColorTokens, type ThemeName } from '@plaaka/tokens';
import type { ThemePreference } from '@plaaka/types';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

interface ThemeContextValue {
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  name: ThemeName;
  colors: ColorTokens;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/**
 * System / Light / Dark. In Phase 1 the preference is saved to the user's
 * account (build prompt §13) and restored on sign-in.
 */
export function ThemeProvider({ children, initial = 'system' }: { children: ReactNode; initial?: ThemePreference }) {
  const system = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>(initial);
  const value = useMemo(() => {
    const name = resolveTheme(preference, system === 'dark');
    return { preference, setPreference, name, colors: colors[name] };
  }, [preference, system]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
