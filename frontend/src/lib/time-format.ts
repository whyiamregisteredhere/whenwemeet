import { useEffect, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';

export type ClockFormat = '24h' | '12h';
const KEY = 'when2plan_clock_format';
const EVENT = 'when2plan-clock-format-change';

export function getClockFormat(): ClockFormat {
  try { return window.localStorage.getItem(KEY) === '12h' ? '12h' : '24h'; } catch { return '24h'; }
}

export function setClockFormat(format: ClockFormat): void {
  try { window.localStorage.setItem(KEY, format); } catch { /* storage may be unavailable */ }
  window.dispatchEvent(new Event(EVENT));
}

export function useClockFormat(): [ClockFormat, (format: ClockFormat) => void] {
  const [format, setFormat] = useState<ClockFormat>(getClockFormat);
  useEffect(() => {
    const update = () => setFormat(getClockFormat());
    window.addEventListener(EVENT, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(EVENT, update); window.removeEventListener('storage', update); };
  }, []);
  return [format, setClockFormat];
}

export function formatClock(date: Date, timezone: string): string {
  return formatInTimeZone(date, timezone, getClockFormat() === '12h' ? 'h:mm a' : 'HH:mm');
}
