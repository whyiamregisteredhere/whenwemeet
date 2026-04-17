import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useState } from 'react';

import { I18nProvider } from '../lib/i18n';
import { ProposedSlotsPicker } from '../components/ProposedSlotsPicker';

function ProposedSlotsHarness() {
  const [selectedSlots, setSelectedSlots] = useState(new Set<string>());

  return (
    <I18nProvider>
      <ProposedSlotsPicker
        days={[{ key: '2026-01-05', label: 'Mon' }]}
        selectedSlots={selectedSlots}
        slotDurationMinutes={30}
        rangeStart="09:00"
        rangeEnd="11:00"
        onRangeStartChange={() => undefined}
        onRangeEndChange={() => undefined}
        onSelectedSlotsChange={setSelectedSlots}
      />
      <output data-testid="selected-count">{selectedSlots.size}</output>
    </I18nProvider>
  );
}

describe('ProposedSlotsPicker mobile interactions', () => {
  it('does not toggle slot when touch gesture is used for scrolling', () => {
    render(<ProposedSlotsHarness />);

    const slotButton = screen.getByRole('button', { name: /Mon 09:00/i });
    expect(screen.getByTestId('selected-count')).toHaveTextContent('0');

    fireEvent.pointerDown(slotButton, { pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.pointerMove(slotButton, { pointerType: 'touch', clientX: 20, clientY: 52 });
    fireEvent.pointerUp(slotButton, { pointerType: 'touch', clientX: 20, clientY: 52 });
    fireEvent.click(slotButton);

    expect(screen.getByTestId('selected-count')).toHaveTextContent('0');
  });

  it('toggles slot once for a touch tap', () => {
    render(<ProposedSlotsHarness />);

    const slotButton = screen.getByRole('button', { name: /Mon 09:00/i });
    fireEvent.pointerDown(slotButton, { pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.pointerUp(slotButton, { pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.click(slotButton);

    expect(screen.getByTestId('selected-count')).toHaveTextContent('1');
  });

  it('still supports mouse click selection', () => {
    render(<ProposedSlotsHarness />);

    const slotButton = screen.getByRole('button', { name: /Mon 09:00/i });
    fireEvent.click(slotButton);

    expect(screen.getByTestId('selected-count')).toHaveTextContent('1');
  });

  it('supports touch drag to paint a range', () => {
    render(<ProposedSlotsHarness />);

    const slot0900 = screen.getByRole('button', { name: /Mon 09:00/i });
    const slot1000 = screen.getByRole('button', { name: /Mon 10:00/i });

    fireEvent.pointerDown(slot0900, { pointerType: 'touch', clientX: 20, clientY: 20 });
    fireEvent.pointerMove(slot1000, { pointerType: 'touch', clientX: 20, clientY: 40 });
    fireEvent.pointerEnter(slot1000, { pointerType: 'touch', clientX: 20, clientY: 40 });
    fireEvent.pointerUp(slot1000, { pointerType: 'touch', clientX: 20, clientY: 40 });

    expect(screen.getByTestId('selected-count')).toHaveTextContent('3');
  });
});
