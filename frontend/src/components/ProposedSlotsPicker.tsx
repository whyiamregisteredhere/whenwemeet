import { Fragment, useEffect, useMemo, useRef, useState } from 'react';

import { useI18n } from '../lib/i18n';
import { parseProposedSlotKey, toProposedSlotKey } from '../lib/proposed-slots';

type DayColumn = {
  key: string;
  label: string;
};

type Props = {
  days: DayColumn[];
  selectedSlots: Set<string>;
  slotDurationMinutes: number;
  slotGranularityMinutes?: number;
  rangeStart: string;
  rangeEnd: string;
  onRangeStartChange: (value: string) => void;
  onRangeEndChange: (value: string) => void;
  onSelectedSlotsChange: (next: Set<string>) => void;
  overlayEnabled?: boolean;
  overlayBusySlots?: Set<string>;
  overlaySuggestedSlots?: Set<string>;
  denseDesktop?: boolean;
  rangeControlsPosition?: 'top' | 'bottom' | 'hidden';
};

const MINUTES_IN_HOUR = 60;
const MIN_RANGE_START_MINUTES = 0;
const MAX_RANGE_END_MINUTES = 24 * MINUTES_IN_HOUR;

function parseTime(raw: string): number | null {
  const [h, m] = raw.split(':').map((v) => Number.parseInt(v, 10));
  if (Number.isNaN(h) || Number.isNaN(m)) {
    return null;
  }
  if (h === 24 && m === 0) {
    return 24 * 60;
  }
  if (h < 0 || h > 23 || m < 0 || m > 59) {
    return null;
  }
  return h * 60 + m;
}

function formatTime(minutes: number): string {
  const total = Math.max(0, Math.min(24 * 60, minutes));
  const h = String(Math.floor(total / 60)).padStart(2, '0');
  const m = String(total % 60).padStart(2, '0');
  return `${h}:${m}`;
}

function formatDurationLabel(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) {
    return `${hours}h ${minutes}m`;
  }
  if (hours > 0) {
    return `${hours}h`;
  }
  return `${minutes}m`;
}

function buildRows(start: string, end: string, stepMinutes: number): string[] {
  const from = parseTime(start);
  const to = parseTime(end);
  if (from === null || to === null || to <= from || stepMinutes < 1) {
    return [];
  }
  const rows: string[] = [];
  for (let current = from; current < to; current += stepMinutes) {
    rows.push(formatTime(current));
  }
  return rows;
}

function roundUpToStep(minutes: number, stepMinutes: number): number {
  return Math.ceil(minutes / stepMinutes) * stepMinutes;
}

function roundDownToStep(minutes: number, stepMinutes: number): number {
  return Math.floor(minutes / stepMinutes) * stepMinutes;
}

function buildTimeOptions(minMinutes: number, maxMinutes: number, stepMinutes: number): string[] {
  if (maxMinutes < minMinutes) {
    return [];
  }
  const start = roundUpToStep(minMinutes, stepMinutes);
  const end = roundDownToStep(maxMinutes, stepMinutes);
  if (end < start) {
    return [];
  }
  const out: string[] = [];
  for (let current = start; current <= end; current += stepMinutes) {
    out.push(formatTime(current));
  }
  return out;
}

export function ProposedSlotsPicker({
  days,
  selectedSlots,
  slotDurationMinutes,
  slotGranularityMinutes = 30,
  rangeStart,
  rangeEnd,
  onRangeStartChange,
  onRangeEndChange,
  onSelectedSlotsChange,
  overlayEnabled = false,
  overlayBusySlots = new Set<string>(),
  overlaySuggestedSlots = new Set<string>(),
  denseDesktop = false,
  rangeControlsPosition = 'top'
}: Props) {
  const { pick } = useI18n();
  const stepMinutes = Number.isFinite(slotGranularityMinutes) && slotGranularityMinutes > 0 ? slotGranularityMinutes : 30;
  const minGridWidth = 64 + days.length * (denseDesktop ? 124 : 136);
  const [dragging, setDragging] = useState(false);
  const [dragMode, setDragMode] = useState<'add' | 'remove'>('add');
  const suppressClickRef = useRef(false);
  const touchGestureRef = useRef<{
    active: boolean;
    moved: boolean;
  } | null>(null);

  const rows = useMemo(() => buildRows(rangeStart, rangeEnd, stepMinutes), [rangeStart, rangeEnd, stepMinutes]);
  const rangeStartMinutes = useMemo(() => parseTime(rangeStart), [rangeStart]);
  const rangeEndMinutes = useMemo(() => parseTime(rangeEnd), [rangeEnd]);
  const startTimeOptions = useMemo(() => {
    const maxStart = Math.min(MAX_RANGE_END_MINUTES - stepMinutes, (rangeEndMinutes ?? MAX_RANGE_END_MINUTES) - stepMinutes);
    return buildTimeOptions(MIN_RANGE_START_MINUTES, maxStart, stepMinutes);
  }, [rangeEndMinutes, stepMinutes]);
  const endTimeOptions = useMemo(() => {
    const minEnd = Math.max(stepMinutes, (rangeStartMinutes ?? MIN_RANGE_START_MINUTES) + stepMinutes);
    return buildTimeOptions(minEnd, MAX_RANGE_END_MINUTES, stepMinutes);
  }, [rangeStartMinutes, stepMinutes]);

  useEffect(() => {
    if (startTimeOptions.length === 0 || endTimeOptions.length === 0) {
      return;
    }
    if (!startTimeOptions.includes(rangeStart)) {
      onRangeStartChange(startTimeOptions[0]);
      return;
    }
    if (!endTimeOptions.includes(rangeEnd)) {
      onRangeEndChange(endTimeOptions[0]);
      return;
    }
  }, [endTimeOptions, onRangeEndChange, onRangeStartChange, rangeEnd, rangeStart, startTimeOptions]);

  const selectableTimes = useMemo(() => {
    const from = parseTime(rangeStart);
    const to = parseTime(rangeEnd);
    const set = new Set<string>();
    if (from === null || to === null || to - from < stepMinutes || slotDurationMinutes < 15 || slotDurationMinutes > 24 * 60) {
      return set;
    }
    for (let current = from; current + slotDurationMinutes <= to; current += stepMinutes) {
      set.add(formatTime(current));
    }
    return set;
  }, [rangeStart, rangeEnd, slotDurationMinutes, stepMinutes]);

  const coverageByCell = useMemo(() => {
    const rowSet = new Set(rows);
    const map = new Map<
      string,
      {
        start: string;
        end: string;
      }
    >();

    for (const key of selectedSlots) {
      const parsed = parseProposedSlotKey(key);
      if (!parsed) {
        continue;
      }
      const startMinutes = parseTime(parsed.time);
      if (startMinutes === null) {
        continue;
      }
      const endMinutes = startMinutes + slotDurationMinutes;
      const end = formatTime(endMinutes);

      for (let cursor = startMinutes; cursor < endMinutes; cursor += stepMinutes) {
        const rowTime = formatTime(cursor);
        if (!rowSet.has(rowTime)) {
          continue;
        }
        const cellKey = toProposedSlotKey(parsed.dayKey, rowTime);
        if (!map.has(cellKey)) {
          map.set(cellKey, { start: parsed.time, end });
        }
      }
    }

    return map;
  }, [rows, selectedSlots, slotDurationMinutes, stepMinutes]);

  useEffect(() => {
    const validDays = new Set(days.map((day) => day.key));
    const validTimes = selectableTimes;
    let changed = false;
    const next = new Set<string>();
    for (const key of selectedSlots) {
      const parsed = parseProposedSlotKey(key);
      if (!parsed) {
        changed = true;
        continue;
      }
      if (!validDays.has(parsed.dayKey) || !validTimes.has(parsed.time)) {
        changed = true;
        continue;
      }
      next.add(key);
    }
    if (changed) {
      onSelectedSlotsChange(next);
    }
  }, [days, selectableTimes, selectedSlots, onSelectedSlotsChange]);

  const toggleSlot = (dayKey: string, row: string, mode: 'add' | 'remove') => {
    if (!selectableTimes.has(row)) {
      return;
    }
    const key = toProposedSlotKey(dayKey, row);
    const nextSelected = mode === 'add';
    const alreadySelected = selectedSlots.has(key);
    if (alreadySelected === nextSelected) {
      return;
    }
    const next = new Set(selectedSlots);
    if (nextSelected) {
      next.add(key);
    } else {
      next.delete(key);
    }
    onSelectedSlotsChange(next);
  };

  const rangeControls =
    rangeControlsPosition === 'hidden' ? null : (
      <div className="grid gap-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs text-slate-600">
            <span>{pick('Earliest start time', 'Найраніший час початку')}</span>
            <select
              value={rangeStart}
              onChange={(e) => onRangeStartChange(e.target.value)}
              className="h-10 rounded-xl border border-slate-300 bg-white px-3"
            >
              {startTimeOptions.map((option) => (
                <option key={`start-${option}`} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-slate-600">
            <span>{pick('Latest end time', 'Найпізніший час завершення')}</span>
            <select
              value={rangeEnd}
              onChange={(e) => onRangeEndChange(e.target.value)}
              className="h-10 rounded-xl border border-slate-300 bg-white px-3"
            >
              {endTimeOptions.map((option) => (
                <option key={`end-${option}`} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="text-[11px] text-slate-500">
          {pick(
            'Earliest is the first allowed start. Latest is the end boundary, so selected slots must finish by this time.',
            'Найраніший — це перший дозволений час початку. Найпізніший — межа завершення, тому обрані слоти мають закінчуватися до цього часу.'
          )}
        </p>
        <p className="text-[11px] text-slate-500">
          {pick('Selected time window', 'Обране вікно часу')}: {rangeStart} {pick('to', 'до')} {rangeEnd}.{' '}
          {pick('Tap a start time every', 'Оберіть час початку кожні')} {stepMinutes}{' '}
          {pick('minutes. Each selected start covers', 'хвилин. Кожен старт покриває')} {formatDurationLabel(slotDurationMinutes)}.
        </p>
      </div>
    );

  return (
    <section className={`grid min-w-0 ${denseDesktop ? 'gap-2' : 'gap-3'}`}>
      {rangeControlsPosition === 'top' && rangeControls}

      {days.length === 0 ? (
        <p className="text-sm text-slate-600">
          {pick(
            'Choose dates or weekdays first, then paint the times that could work.',
            'Спочатку оберіть дати або дні тижня, а потім позначте часи, які можуть підійти.'
          )}
        </p>
      ) : rows.length === 0 || selectableTimes.size === 0 ? (
        <p className="text-sm text-rose-700">{pick('Choose a valid time window.', 'Оберіть коректне вікно часу.')}</p>
      ) : (
        <div className="min-w-0 overflow-x-auto rounded-[20px] border border-slate-200 bg-white">
          <div
            className={`grid gap-1 ${denseDesktop ? 'p-1.5' : 'p-2'}`}
            style={{ gridTemplateColumns: `64px repeat(${days.length}, minmax(0, 1fr))`, minWidth: `${minGridWidth}px` }}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onPointerMove={(eventPointer) => {
              if (dragging) {
                eventPointer.preventDefault();
              }
            }}
          >
            <div />
            {days.map((day) => (
              <div
                key={day.key}
                className={`rounded-lg border border-slate-200 bg-soft/60 px-1 text-center font-semibold text-ink ${denseDesktop ? 'py-0.5 text-[10px]' : 'py-1 text-[10px] sm:text-xs'}`}
              >
                {day.label}
              </div>
            ))}

            {rows.map((row) => (
              <Fragment key={row}>
                <div className={`flex items-center justify-end pr-1 font-medium text-slate-500 ${denseDesktop ? 'text-[10px]' : 'text-[10px] sm:text-xs'}`}>{row}</div>
                {days.map((day) => {
                  const key = toProposedSlotKey(day.key, row);
                  const selected = selectedSlots.has(key);
                  const selectable = selectableTimes.has(row);
                  const coverage = coverageByCell.get(key);
                  const covered = !selected && Boolean(coverage);
                  const busyByOverlay = overlayEnabled && overlayBusySlots.has(key);
                  const suggestedByOverlay = overlayEnabled && overlaySuggestedSlots.has(key);
                  const rangeLabel = coverage
                    ? `${coverage.start} ${pick('to', 'до')} ${coverage.end}`
                    : `${row} ${pick('to', 'до')} ${formatTime((parseTime(row) || 0) + slotDurationMinutes)}`;
                  const selectedRangeLabel = coverage
                    ? `${coverage.start}-${coverage.end}`
                    : `${row}-${formatTime((parseTime(row) || 0) + slotDurationMinutes)}`;
                  return (
                    <button
                      key={`${day.key}-${row}`}
                      type="button"
                      className={`relative ${denseDesktop ? 'h-8' : 'h-9'} rounded-md border transition ${
                        selected
                          ? 'border-accent bg-accent'
                          : covered
                            ? 'border-emerald-200 bg-emerald-50'
                            : busyByOverlay
                              ? 'border-rose-300 bg-rose-50'
                              : suggestedByOverlay
                                ? 'border-emerald-400 bg-emerald-50'
                                : selectable
                                  ? 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50'
                                  : 'border-slate-100 bg-slate-50'
                      }`}
                      disabled={!selectable}
                      title={
                        selected
                          ? `${pick('Start slot', 'Стартовий слот')} ${rangeLabel}`
                          : covered
                            ? `${pick('Covered by', 'Покрито')} ${rangeLabel}`
                            : `${pick('Start slot', 'Стартовий слот')} ${rangeLabel}`
                      }
                      onPointerDown={(eventPointer) => {
                        if (!selectable) {
                          return;
                        }
                        if (eventPointer.pointerType === 'mouse') {
                          eventPointer.preventDefault();
                          const mode = selected ? 'remove' : 'add';
                          setDragMode(mode);
                          setDragging(true);
                          suppressClickRef.current = true;
                          toggleSlot(day.key, row, mode);
                          return;
                        }
                        touchGestureRef.current = {
                          active: true,
                          moved: false
                        };
                      }}
                      onPointerMove={() => {
                        const touchGesture = touchGestureRef.current;
                        if (!touchGesture || !touchGesture.active) {
                          return;
                        }
                        touchGesture.moved = true;
                      }}
                      onPointerEnter={() => {
                        if (dragging) {
                          toggleSlot(day.key, row, dragMode);
                        }
                      }}
                      onPointerUp={(eventPointer) => {
                        if (eventPointer.pointerType === 'mouse') {
                          setDragging(false);
                          if (suppressClickRef.current) {
                            window.setTimeout(() => {
                              suppressClickRef.current = false;
                            }, 0);
                          }
                          return;
                        }
                        const touchGesture = touchGestureRef.current;
                        if (touchGesture?.active) {
                          if (!touchGesture.moved) {
                            toggleSlot(day.key, row, selected ? 'remove' : 'add');
                          }
                          touchGestureRef.current = null;
                          suppressClickRef.current = true;
                          window.setTimeout(() => {
                            suppressClickRef.current = false;
                          }, 0);
                        }
                      }}
                      onPointerCancel={() => {
                        if (dragging) {
                          setDragging(false);
                        }
                        touchGestureRef.current = null;
                      }}
                      onClick={() => {
                        if (!selectable) {
                          return;
                        }
                        if (suppressClickRef.current) {
                          return;
                        }
                        toggleSlot(day.key, row, selected ? 'remove' : 'add');
                      }}
                    >
                      {selected && (
                        <span className="pointer-events-none absolute left-1 top-0.5 hidden text-[9px] font-semibold text-white sm:inline">
                          {pick('START', 'СТАРТ')}
                        </span>
                      )}
                      {covered && !selected && (
                        <span className="pointer-events-none absolute left-1 top-0.5 hidden text-[9px] font-semibold text-emerald-800 sm:inline">
                          {pick('COVERED', 'ПОКРИТО')}
                        </span>
                      )}
                      {busyByOverlay && !selected && (
                        <span className="pointer-events-none absolute right-1 top-0.5 hidden text-[9px] font-semibold text-rose-700 sm:inline">
                          BUSY
                        </span>
                      )}
                      {suggestedByOverlay && !selected && !covered && (
                        <span className="pointer-events-none absolute right-1 top-0.5 hidden text-[9px] font-semibold text-emerald-700 sm:inline">
                          FREE
                        </span>
                      )}
                      {selected && (
                        <span className="pointer-events-none absolute bottom-0.5 right-1 hidden text-[9px] font-semibold text-white sm:inline">
                          {selectedRangeLabel}
                        </span>
                      )}
                      <span className="sr-only">{day.label} {row}</span>
                    </button>
                  );
                })}
              </Fragment>
            ))}
          </div>
        </div>
      )}
      {rangeControlsPosition === 'bottom' && rangeControls}
      <div className={`flex flex-wrap gap-2 text-[11px] text-slate-600 ${denseDesktop ? 'mt-2' : 'mt-3'}`}>
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-accent" />
          {pick('Selected start', 'Вибраний старт')}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-50 ring-1 ring-emerald-200" />
          {pick('Covered by selected duration', 'Покрито вибраною тривалістю')}
        </span>
        {overlayEnabled && (
          <>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-rose-100 ring-1 ring-rose-300" />
              Busy from calendar
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-white px-2 py-1">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-100 ring-1 ring-emerald-400" />
              Suggested free slot
            </span>
          </>
        )}
      </div>
    </section>
  );
}
