import { createContext, ReactNode, useContext, useEffect, useMemo } from 'react';

export type Theme = 'light' | 'dark';
export type ThemePreference = Theme | 'system';

type ThemeValue = {
  theme: Theme;
  preference: ThemePreference;
  setTheme: (theme: Theme) => void;
  setThemePreference: (preference: ThemePreference) => void;
};

const STORAGE_KEY = 'when2plan_theme';
const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const setThemePreference = (_next: ThemePreference) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, 'light');
    } catch {
      // ignore storage write errors
    }
  };
  const setTheme = (_next: Theme) => setThemePreference('light');
  const theme: Theme = 'light';
  const preference: ThemePreference = 'light';

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark');
    root.dataset.theme = 'light';
    root.dataset.themePreference = 'light';
  }, []);

  const value = useMemo<ThemeValue>(
    () => ({
      theme,
      preference,
      setTheme,
      setThemePreference
    }),
    [theme, preference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within ThemeProvider');
  }
  return context;
}
