import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { WhyWhenWeMeetPage } from '../pages/WhyWhenWeMeetPage';

function renderWhyPage() {
  return render(
    <MemoryRouter initialEntries={['/why-whenwemeet']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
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
    expect(
      screen.getByText('A lightweight scheduling poll for groups. Send one link, collect replies on one grid, and choose from the strongest overlap.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create event' }).length).toBeGreaterThan(0);
    expect(screen.getByText('No signup')).toBeInTheDocument();
    expect(screen.getByText('Mobile-first')).toBeInTheDocument();
    expect(screen.getByText('Timezone-safe')).toBeInTheDocument();
    expect(screen.getByText('Share by link')).toBeInTheDocument();
  });

  it('shows how it works, product proof, and final CTA', () => {
    renderWhyPage();

    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.getByText('Set the options once, send one link, and compare replies on one grid.')).toBeInTheDocument();
    expect(screen.getAllByText('Set times').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pick the options once').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Collect votes').length).toBeGreaterThan(0);
    expect(screen.getAllByText('People respond on one grid').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Pick the best').length).toBeGreaterThan(0);
    expect(screen.getAllByText('The strongest overlap stands out').length).toBeGreaterThan(0);

    expect(screen.getByText('Respond fast')).toBeInTheDocument();
    expect(screen.getByText('Voters open the link and respond')).toBeInTheDocument();
    expect(screen.getByText('Local time')).toBeInTheDocument();
    expect(screen.getByText('Each person sees times in their timezone')).toBeInTheDocument();
    expect(screen.getByText('One grid')).toBeInTheDocument();
    expect(screen.getByText('The group compares availability in one place')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'A clear answer, not just a grid' })).toBeInTheDocument();
    expect(screen.getByText('People vote in their own timezone. Darker slots show stronger overlap. The organizer can spot the best option without decoding a wall of responses.')).toBeInTheDocument();
    expect(screen.getByText('Lighter = fewer people')).toBeInTheDocument();
    expect(screen.getByText('Darker = more people')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Create the event. Send the link.' })).toBeInTheDocument();
    expect(screen.getByText('Let the group reply on one page, then choose from the overlap.')).toBeInTheDocument();
  });
});
