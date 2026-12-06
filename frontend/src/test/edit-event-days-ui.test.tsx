import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EditEventDays from '../components/EditEventDays';
import { I18nProvider } from '../lib/i18n';
import type { EventSlot } from '../types/api';

const updateEventDays = vi.fn();
vi.mock('../api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../api/client')>()),
  updateEventDays: (...args: unknown[]) => updateEventDays(...args)
}));

const slot = (start: string): EventSlot => ({ slot_start_utc: start, slot_end_utc: start } as EventSlot);

function renderDays(props: Partial<Parameters<typeof EditEventDays>[0]> = {}) {
  const onSaved = vi.fn();
  render(
    <I18nProvider>
      <EditEventDays
        slug="poll"
        eventType="one_time"
        timezone="UTC"
        slots={[slot('2099-06-15T09:00:00.000Z'), slot('2099-06-16T09:00:00.000Z')]}
        organizerToken="org"
        onSaved={onSaved}
        {...props}
      />
    </I18nProvider>
  );
  return { onSaved };
}

describe('EditEventDays', () => {
  beforeEach(() => {
    updateEventDays.mockReset().mockResolvedValue({ ok: true });
  });

  it('removes a wrong date, warns about its votes, and saves the rest', async () => {
    const user = userEvent.setup();
    const { onSaved } = renderDays();
    await user.click(screen.getByText('Change days'));
    expect(screen.getByRole('button', { name: 'Save days' })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Remove .*16/ }));
    expect(screen.getByText('Votes on removed days will be deleted.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save days' }));

    expect(updateEventDays).toHaveBeenCalledWith('poll', { one_time_dates: ['2099-06-15'] }, 'org');
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(await screen.findByText('Days updated.')).toBeInTheDocument();
  });

  it('weekly polls toggle weekdays', async () => {
    const user = userEvent.setup();
    // 2099-06-15 is a Monday.
    renderDays({ eventType: 'recurring', slots: [slot('2099-06-15T09:00:00.000Z')] });
    await user.click(screen.getByText('Change days'));
    expect(screen.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Fri' }));
    await user.click(screen.getByRole('button', { name: 'Save days' }));
    expect(updateEventDays).toHaveBeenCalledWith('poll', { recurring_weekdays: [1, 5] }, 'org');
  });

  it('shows the server reason when saving fails', async () => {
    updateEventDays.mockRejectedValue(new Error('All chosen times are in the past'));
    const user = userEvent.setup();
    renderDays();
    await user.click(screen.getByText('Change days'));
    await user.click(screen.getByRole('button', { name: /Remove .*16/ }));
    await user.click(screen.getByRole('button', { name: 'Save days' }));
    expect(await screen.findByText('All chosen times are in the past')).toBeInTheDocument();
  });
});
