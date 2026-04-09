import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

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

describe('/about redirect', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('redirects /about to /why-whenwemeet and lands on the positioning page', async () => {
    renderAppAt('/about');

    await screen.findByRole('heading', {
      name: 'The simplest modern way to coordinate a group fast'
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe('/why-whenwemeet');
    });
  });
});
