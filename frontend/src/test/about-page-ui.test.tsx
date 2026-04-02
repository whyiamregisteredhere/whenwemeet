import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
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

  it('renders a simple english hero and primary CTA', () => {
    window.localStorage.setItem('when2plan_locale', 'de');
    renderAboutPage();

    expect(screen.getByRole('heading', { name: 'Find a time your whole group can make.' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create a poll' })[0]).toBeInTheDocument();
  });

  it('opens footer feedback dialog on promo page', async () => {
    const user = userEvent.setup();
    renderAboutPage();

    await user.click(screen.getByRole('button', { name: 'Share feedback' }));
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
