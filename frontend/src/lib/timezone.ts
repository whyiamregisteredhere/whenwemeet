import { formatInTimeZone } from 'date-fns-tz';

import type { EventSlot, HeatmapSlot } from '../types/api';
export type GridCell = {
  dayKey: string;
  timeKey: string;
  slotStartUTC: string;
};

export type GridModel = {
  days: Array<{ key: string; label: string; sort: number }>;
  rowTimes: Array<{ key: string; label: string; sort: number }>;
  cells: GridCell[];
};

function parseHmToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map((part) => Number.parseInt(part, 10));
  return (Number.isNaN(hours) ? 0 : hours) * 60 + (Number.isNaN(minutes) ? 0 : minutes);
}

export function buildGridModelFromSlots(
  eventSlots: EventSlot[],
  displayTimezone: string,
  displayLocale = 'en-US',
  eventType: 'one_time' | 'recurring' = 'one_time'
): GridModel {
  const dayMap = new Map<string, { key: string; label: string; sort: number }>();
  const timeMap = new Map<string, { key: string; label: string; sort: number }>();
  const cells: GridCell[] = [];
  const localizedDayFormatter = new Intl.DateTimeFormat(displayLocale, {
    timeZone: displayTimezone,
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });
  const localizedWeekdayFormatter = new Intl.DateTimeFormat(displayLocale, {
    timeZone: displayTimezone,
    weekday: 'long'
  });

  for (const slot of eventSlots) {
    const date = new Date(slot.slot_start_utc);
    const isRecurring = eventType === 'recurring';
    const localDayKey = isRecurring
      ? String(Number.parseInt(formatInTimeZone(date, displayTimezone, 'i'), 10) % 7)
      : formatInTimeZone(date, displayTimezone, 'yyyy-MM-dd');
    let localDayLabel = isRecurring
      ? formatInTimeZone(date, displayTimezone, 'EEEE')
      : formatInTimeZone(date, displayTimezone, 'EEE MMM d');
    try {
      localDayLabel = isRecurring ? localizedWeekdayFormatter.format(date) : localizedDayFormatter.format(date);
    } catch {
      // keep the formatInTimeZone fallback label
    }
    const localTimeKey = formatInTimeZone(date, displayTimezone, 'HH:mm');
    const localTimeLabel = localTimeKey;
    const localTimeSort = parseHmToMinutes(localTimeKey);
    const localDaySort = isRecurring
      ? Number.parseInt(localDayKey, 10)
      : Number.parseInt(localDayKey.replace(/-/g, ''), 10);

    dayMap.set(localDayKey, {
      key: localDayKey,
      label: localDayLabel,
      sort: localDaySort
    });
    timeMap.set(localTimeKey, {
      key: localTimeKey,
      label: localTimeLabel,
      sort: localTimeSort
    });
    cells.push({
      dayKey: localDayKey,
      timeKey: localTimeKey,
      slotStartUTC: slot.slot_start_utc
    });
  }

  const days = [...dayMap.values()].sort((a, b) => (a.sort === b.sort ? a.key.localeCompare(b.key) : a.sort - b.sort));
  const rowTimes = [...timeMap.values()].sort((a, b) => (a.sort === b.sort ? a.key.localeCompare(b.key) : a.sort - b.sort));

  return { days, rowTimes, cells };
}

