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
  it('renders the required hero copy and primary CTA', () => {
    renderWhyPage();

    expect(screen.getByText('WHY WHENWEMEET')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', {
        name: 'The simplest modern way to coordinate a group fast'
      })
    ).toBeInTheDocument();
    expect(screen.getByText('Simple enough to start instantly. Strong enough to finish clearly.')).toBeInTheDocument();
    expect(screen.getByText('Stop chasing people in chat to find a time.')).toBeInTheDocument();
    expect(
      screen.getByText('Create an event, share one link, and get to a clear answer fast — on any device, in every timezone.')
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Create an event' })[0]).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'See how it works' }).length).toBeGreaterThan(0);
  });

  it('shows the single proof block and the required positioning sections', () => {
    renderWhyPage();

    expect(screen.getByRole('heading', { name: 'Create → Share → Decide' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Create' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Share' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Decide' })).toBeInTheDocument();
    expect(screen.getByText('Set times in seconds')).toBeInTheDocument();
    expect(screen.getByText('Send one link')).toBeInTheDocument();
    expect(screen.getByText('See the best time clearly')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: 'Why group scheduling still needs a simple tool' })).toBeInTheDocument();
    expect(screen.getByText('Too casual for scheduling software')).toBeInTheDocument();
    expect(screen.getByText('Too messy in group chat')).toBeInTheDocument();
    expect(screen.getByText('Too slow with back-and-forth messages')).toBeInTheDocument();
    expect(
      screen.getByText(
        'Most group plans are too casual for scheduling software and too messy for chat. When you just need to find a time that works, the fastest tool is still a shared availability view.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'The idea is simple. The experience often isn’t.' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Phone use should not feel like compromise' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Timezone confusion creates avoidable mistakes' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A full grid is not the same as a decision' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What we kept. What we fixed.' })).toBeInTheDocument();
    expect(
      screen.getByText('We kept the speed that makes grid scheduling useful. We fixed the parts that make it frustrating in real use.')
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Group scheduling should feel this simple' })).toBeInTheDocument();
    expect(screen.getByText('Simple for the first action. Useful all the way to the final answer.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Why groups choose WhenWeMeet' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'A simpler upgrade from older scheduling tools' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Create the event. Share the link. Get the answer.' })).toBeInTheDocument();
    expect(screen.getByText('No signup required • Works on any device • Fast to create')).toBeInTheDocument();
    expect(screen.getByText('No signup. Fast setup. A faster way to get your group to a decision.')).toBeInTheDocument();
  });
});
