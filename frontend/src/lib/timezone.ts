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

export type TimezoneDetection = {
  timezone: string;
  detected: boolean;
  source: 'browser' | 'ip' | 'fallback';
};

function isValidIanaTimezone(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function detectTimezone(): TimezoneDetection {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimezone(tz)) {
      return { timezone: tz, detected: true, source: 'browser' };
    }
  } catch {
    // no-op
  }
  return { timezone: 'UTC', detected: false, source: 'fallback' };
}

export async function detectTimezoneWithFallback(): Promise<TimezoneDetection> {
  const browser = detectTimezone();
  if (browser.detected) {
    return browser;
  }

  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    const response = await fetch('https://worldtimeapi.org/api/ip', { signal: controller.signal });
    window.clearTimeout(timeout);
    if (response.ok) {
      const payload = (await response.json()) as { timezone?: string };
      if (isValidIanaTimezone(payload.timezone)) {
        return { timezone: payload.timezone, detected: true, source: 'ip' };
      }
    }
  } catch {
    // no-op
  }
  return browser;
}

function parseHmToMinutes(value: string): number {
  const [hours, minutes] = value.split(':').map((part) => Number.parseInt(part, 10));
  return (Number.isNaN(hours) ? 0 : hours) * 60 + (Number.isNaN(minutes) ? 0 : minutes);
}

export function buildGridModelFromSlots(eventSlots: EventSlot[], displayTimezone: string, displayLocale = 'en-US'): GridModel {
  const dayMap = new Map<string, { key: string; label: string; sort: number }>();
  const timeMap = new Map<string, { key: string; label: string; sort: number }>();
  const cells: GridCell[] = [];
  const localizedDayFormatter = new Intl.DateTimeFormat(displayLocale, {
    timeZone: displayTimezone,
    weekday: 'short',
    month: 'short',
    day: 'numeric'
  });

  for (const slot of eventSlots) {
    const date = new Date(slot.slot_start_utc);
    const localDayKey = formatInTimeZone(date, displayTimezone, 'yyyy-MM-dd');
    let localDayLabel = formatInTimeZone(date, displayTimezone, 'EEE MMM d');
    try {
      localDayLabel = localizedDayFormatter.format(date);
    } catch {
      // keep the formatInTimeZone fallback label
    }
    const localTimeKey = formatInTimeZone(date, displayTimezone, 'HH:mm');
    const localTimeLabel = localTimeKey;
    const localTimeSort = parseHmToMinutes(localTimeKey);

    dayMap.set(localDayKey, {
      key: localDayKey,
      label: localDayLabel,
      sort: Number.parseInt(localDayKey.replace(/-/g, ''), 10)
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

export function formatTimeInTimezone(slotStartUTC: string, timezone: string): string {
  return formatInTimeZone(new Date(slotStartUTC), timezone, 'HH:mm');
}

export function heatmapCountMap(heatmap: HeatmapSlot[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const slot of heatmap) {
    map.set(slot.slot_start_utc, slot.count);
  }
  return map;
}

export function bestSlots(heatmap: HeatmapSlot[]): HeatmapSlot[] {
  const score = (slot: HeatmapSlot): number => {
    const available = slot.available_count ?? slot.count;
    const ifNeeded = slot.if_needed_count ?? Math.max(0, slot.count - available);
    return available + ifNeeded * 0.5;
  };
  return [...heatmap]
    .sort((a, b) => {
      const scoreDiff = score(b) - score(a);
      if (scoreDiff !== 0) {
        return scoreDiff;
      }
      if (b.count !== a.count) {
        return b.count - a.count;
      }
      return a.slot_start_utc.localeCompare(b.slot_start_utc);
    })
    .slice(0, 3);
}
