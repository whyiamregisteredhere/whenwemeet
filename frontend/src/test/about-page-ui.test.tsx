import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import { I18nProvider, type Locale } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { AboutPage } from '../pages/AboutPage';

function renderAboutPage() {
  return render(
    <MemoryRouter initialEntries={['/about']}>
      <ThemeProvider>
        <I18nProvider>
          <AboutPage />
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('AboutPage localization behavior', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders localized headings and free-forever copy for all supported locales', () => {
    const cases: Array<{ locale: Locale; heading: string; freeBody: string }> = [
      { locale: 'en', heading: 'About whenwemeet.io', freeBody: 'whenwemeet.io is free forever.' },
      { locale: 'uk', heading: 'Про whenwemeet.io', freeBody: 'whenwemeet.io безкоштовний назавжди.' },
      { locale: 'zh-Hans', heading: '关于 whenwemeet.io', freeBody: 'whenwemeet.io 永久免费。' },
      { locale: 'es', heading: 'Acerca de whenwemeet.io', freeBody: 'whenwemeet.io es gratis para siempre.' },
      { locale: 'hi', heading: 'whenwemeet.io के बारे में', freeBody: 'whenwemeet.io हमेशा मुफ्त है।' },
      { locale: 'fr', heading: 'À propos de whenwemeet.io', freeBody: 'whenwemeet.io est gratuit pour toujours.' },
      { locale: 'de', heading: 'Über whenwemeet.io', freeBody: 'whenwemeet.io ist für immer kostenlos.' },
      { locale: 'pt-BR', heading: 'Sobre whenwemeet.io', freeBody: 'O whenwemeet.io é grátis para sempre.' },
      { locale: 'pl', heading: 'O whenwemeet.io', freeBody: 'whenwemeet.io jest darmowy na zawsze.' }
    ];

    for (const entry of cases) {
      window.localStorage.setItem('when2plan_locale', entry.locale);
      const { unmount } = renderAboutPage();

      expect(screen.getByRole('heading', { name: entry.heading })).toBeInTheDocument();
      expect(screen.getByText(entry.freeBody)).toBeInTheDocument();
      expect(screen.queryByText(/available to everyone/i)).not.toBeInTheDocument();

      unmount();
      window.localStorage.clear();
    }
  });

  it('updates About page content when language is switched', async () => {
    const user = userEvent.setup();
    renderAboutPage();

    await user.selectOptions(screen.getByRole('combobox'), 'pl');
    expect(screen.getByRole('heading', { name: 'O whenwemeet.io' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox'), 'de');
    expect(screen.getByRole('heading', { name: 'Über whenwemeet.io' })).toBeInTheDocument();
  });
});
