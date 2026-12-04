import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { I18nProvider, useI18n } from '../lib/i18n';

function LocaleProbe() {
  const { locale, pick } = useI18n();

  return (
    <div>
      <p data-testid="locale">{locale}</p>
      <p>{pick('Create event', 'Створити подію')}</p>
    </div>
  );
}

function setNavigatorLocales(primary: string, list: string[]) {
  Object.defineProperty(window.navigator, 'language', {
    configurable: true,
    value: primary
  });
  Object.defineProperty(window.navigator, 'languages', {
    configurable: true,
    value: list
  });
}

describe('I18n auto locale detection', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('uses browser locale when no saved locale exists', async () => {
    window.localStorage.clear();
    setNavigatorLocales('de-DE', ['de-DE', 'en-US']);

    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>
    );

    expect(screen.getByTestId('locale')).toHaveTextContent('de');
    expect(await screen.findByText('Veranstaltung erstellen')).toBeInTheDocument();
  });

  it('prefers saved locale over browser locale after user override', async () => {
    window.localStorage.setItem('whenwemeet_locale', 'fr');
    setNavigatorLocales('de-DE', ['de-DE', 'en-US']);

    render(
      <I18nProvider>
        <LocaleProbe />
      </I18nProvider>
    );

    expect(screen.getByTestId('locale')).toHaveTextContent('fr');
    expect(await screen.findByText('Créer un événement')).toBeInTheDocument();
  });
});
