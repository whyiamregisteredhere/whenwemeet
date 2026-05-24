import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { PrivacyPage } from '../pages/PrivacyPage';

function renderPrivacyPage() {
  return render(
    <MemoryRouter initialEntries={['/privacy']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <ThemeProvider>
        <I18nProvider>
          <PrivacyPage />
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('PrivacyPage', () => {
  it('renders the core trust and contact sections', () => {
    renderPrivacyPage();

    expect(screen.getByRole('heading', { name: 'What whenwemeet.io stores and why' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What may be stored' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Deletion and expiration' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Support, abuse, and security contact' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'whenwemeet.suppport@gmail.com' })).toHaveAttribute(
      'href',
      'mailto:whenwemeet.suppport@gmail.com'
    );
    expect(screen.getByRole('link', { name: 'Security / abuse report' })).toHaveAttribute(
      'href',
      expect.stringContaining('mailto:whenwemeet.suppport@gmail.com')
    );
  });
});
