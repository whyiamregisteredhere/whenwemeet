import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import App from '../App';
import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';

function renderAppAt(path: string) {
  window.history.replaceState({}, '', path);
  return render(
    <ThemeProvider>
      <I18nProvider>
        <App />
      </I18nProvider>
    </ThemeProvider>
  );
}

describe('/privacy route', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders the privacy page', async () => {
    renderAppAt('/privacy');

    expect(await screen.findByRole('heading', { name: 'What whenwemeet.io stores and why' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create event' })).toHaveAttribute('href', '/');
  });
});
