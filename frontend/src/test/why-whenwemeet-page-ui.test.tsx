import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { WhyWhenWeMeetPage } from '../pages/WhyWhenWeMeetPage';

function renderWhyPage() {
  return render(
    <MemoryRouter initialEntries={['/why-whenwemeet']}>
      <ThemeProvider>
        <I18nProvider>
          <WhyWhenWeMeetPage />
        </I18nProvider>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe('WhyWhenWeMeetPage positioning surface', () => {
  it('renders the required hero copy and CTA', () => {
    renderWhyPage();

    expect(screen.getByRole('heading', { name: 'The fastest way to find a group time' })).toBeInTheDocument();
    expect(screen.getByText('Create a poll, share one link, and see the best time clearly. No signup. No booking flow. No messy finish.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create event' }).length).toBeGreaterThan(0);
    expect(screen.getByText('No signup')).toBeInTheDocument();
    expect(screen.getByText('Mobile-first')).toBeInTheDocument();
    expect(screen.getByText('Timezone-safe')).toBeInTheDocument();
    expect(screen.getByText('Share by link')).toBeInTheDocument();
  });

  it('shows how it works, product proof, and final CTA', () => {
    renderWhyPage();

    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.getAllByText('Create').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Set time options fast').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Share').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Send one link').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Decide').length).toBeGreaterThan(0);
    expect(screen.getAllByText('See the strongest overlap').length).toBeGreaterThan(0);

    expect(screen.getByRole('heading', { name: 'A clear answer, not just a grid' })).toBeInTheDocument();
    expect(screen.getByText('People vote in their own timezone. Darker slots show stronger overlap. The organizer can spot the best option without decoding a wall of responses.')).toBeInTheDocument();
    expect(screen.getByText('Lighter = fewer people')).toBeInTheDocument();
    expect(screen.getByText('Darker = more people')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Create the poll. Share the link. Get the answer.' })).toBeInTheDocument();
  });
});
