import { describe, expect, it, beforeEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { ThemeSwitcher } from '../components/ThemeSwitcher';

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn()
    }))
  });
}

function renderThemeSwitcher() {
  return render(
    <ThemeProvider>
      <I18nProvider>
        <ThemeSwitcher />
      </I18nProvider>
    </ThemeProvider>
  );
}

describe('ThemeProvider', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.className = '';
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-theme-preference');
    document.documentElement.style.colorScheme = '';
  });

  it('uses system dark preference when no explicit setting is stored', () => {
    stubMatchMedia(true);
    renderThemeSwitcher();

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.themePreference).toBe('system');
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('switches to explicit light and dark themes and persists the preference', async () => {
    stubMatchMedia(false);
    renderThemeSwitcher();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Dark' }));
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.themePreference).toBe('dark');
    expect(window.localStorage.getItem('whenwemeet_theme')).toBe('dark');

    await user.click(screen.getByRole('button', { name: 'Light' }));
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(document.documentElement.dataset.themePreference).toBe('light');
    expect(window.localStorage.getItem('whenwemeet_theme')).toBe('light');
  });
});
