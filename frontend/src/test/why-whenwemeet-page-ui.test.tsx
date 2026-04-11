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

    expect(screen.getByRole('heading', { name: 'Pick a time. Fast.' })).toBeInTheDocument();
    expect(screen.getByText('Create a poll, share one link, decide clearly.')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create event' }).length).toBeGreaterThan(0);
    expect(screen.getByText('No signup')).toBeInTheDocument();
    expect(screen.getByText('Works on mobile')).toBeInTheDocument();
    expect(screen.getByText('Timezone-safe')).toBeInTheDocument();
    expect(screen.getByText('Under 30 seconds')).toBeInTheDocument();
  });

  it('shows how it works, product proof, and final CTA', () => {
    renderWhyPage();

    expect(screen.getByRole('heading', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.getByText('Create poll')).toBeInTheDocument();
    expect(screen.getByText('Pick times in seconds')).toBeInTheDocument();
    expect(screen.getByText('Share link')).toBeInTheDocument();
    expect(screen.getByText('Send it anywhere')).toBeInTheDocument();
    expect(screen.getByText('Decide')).toBeInTheDocument();
    expect(screen.getByText('See the best time')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Product proof' })).toBeInTheDocument();
    expect(screen.getByText('A simple grid with time options across days.')).toBeInTheDocument();
    expect(screen.getByText('Cells show who can make it.')).toBeInTheDocument();
    expect(screen.getByText('The strongest overlap stands out instantly.')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Create the poll. Get the answer.' })).toBeInTheDocument();
  });
});
