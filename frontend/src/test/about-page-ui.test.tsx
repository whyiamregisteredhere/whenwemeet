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

describe('AboutPage marketing surface', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders localized hero and primary CTA for supported locales', () => {
    const cases: Array<{ locale: Locale; heading: string; cta: string }> = [
      { locale: 'en', heading: 'Find the best time fast. Share one link. Finish cleanly.', cta: 'Create a poll' },
      { locale: 'uk', heading: 'Знайдіть найкращий час швидко. Поділіться одним посиланням. Завершіть без хаосу.', cta: 'Створити опитування' },
      { locale: 'zh-Hans', heading: '快速找到最佳时间。分享一个链接。清晰完成安排。', cta: '创建投票' },
      { locale: 'es', heading: 'Encuentra el mejor horario rápido. Comparte un enlace. Cierra con claridad.', cta: 'Crear encuesta' },
      { locale: 'hi', heading: 'सबसे अच्छा समय जल्दी खोजें। एक लिंक साझा करें। साफ़ तरीके से समाप्त करें।', cta: 'पोल बनाएं' },
      { locale: 'fr', heading: 'Trouvez vite le meilleur créneau. Partagez un lien. Terminez proprement.', cta: 'Créer un sondage' },
      { locale: 'de', heading: 'Finden Sie schnell die beste Zeit. Teilen Sie einen Link. Schließen Sie sauber ab.', cta: 'Umfrage erstellen' },
      { locale: 'pt-BR', heading: 'Encontre o melhor horário rápido. Compartilhe um link. Feche com clareza.', cta: 'Criar enquete' },
      { locale: 'pl', heading: 'Znajdź najlepszy termin szybko. Udostępnij jeden link. Zamknij sprawę jasno.', cta: 'Utwórz ankietę' }
    ];

    for (const entry of cases) {
      window.localStorage.setItem('when2plan_locale', entry.locale);
      const { unmount } = renderAboutPage();

      expect(screen.getByRole('heading', { name: entry.heading })).toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: entry.cta })[0]).toBeInTheDocument();

      unmount();
      window.localStorage.clear();
    }
  });

  it('updates promo content when language is switched', async () => {
    const user = userEvent.setup();
    renderAboutPage();

    await user.selectOptions(screen.getByRole('combobox'), 'pl');
    expect(screen.getByRole('heading', { name: 'Znajdź najlepszy termin szybko. Udostępnij jeden link. Zamknij sprawę jasno.' })).toBeInTheDocument();

    await user.selectOptions(screen.getByRole('combobox'), 'de');
    expect(screen.getByRole('heading', { name: 'Finden Sie schnell die beste Zeit. Teilen Sie einen Link. Schließen Sie sauber ab.' })).toBeInTheDocument();
  });

  it('opens footer feedback dialog on promo page', async () => {
    const user = userEvent.setup();
    renderAboutPage();

    await user.click(screen.getByRole('button', { name: 'Feedback' }));
    expect(screen.getByRole('dialog', { name: 'Send feedback' })).toBeInTheDocument();
  });

  it('surfaces rich SEO entry cards on the promo page', () => {
    renderAboutPage();

    expect(screen.getByRole('link', { name: /When2meet Alternative: whenwemeet\.io/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Doodle Alternative: whenwemeet\.io/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Schedule a Study Group/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Find a Time Across Time Zones/i })).toBeInTheDocument();
  });
});
