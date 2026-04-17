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
  const suppressClickRef = useRef(false);
  const selectedSlotsRef = useRef(selectedSlots);
  const dragListenerCleanupRef = useRef<(() => void) | null>(null);
  const dragPointerRef = useRef<{ target: HTMLButtonElement | null; pointerId: number | null }>({ target: null, pointerId: null });
  const dragStateRef = useRef<{
    anchorDayKey: string;
    anchorRowIndex: number;
    currentDayKey: string;
    currentRowIndex: number;
    mode: 'add' | 'remove';
    baseSelectedSlots: Set<string>;
  } | null>(null);
  const touchGestureRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startY: number;
    dayKey: string;
    rowIndex: number;
    mode: 'add' | 'remove';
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
    selectedSlotsRef.current = selectedSlots;
  }, [selectedSlots]);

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

  const commitSelectedSlots = (next: Set<string>) => {
    selectedSlotsRef.current = next;
    onSelectedSlotsChange(next);
  };

  const toggleSlot = (dayKey: string, row: string, mode: 'add' | 'remove') => {
    if (!selectableTimes.has(row)) {
      return;
    }
    const key = toProposedSlotKey(dayKey, row);
    const nextSelected = mode === 'add';
    const alreadySelected = selectedSlotsRef.current.has(key);
    if (alreadySelected === nextSelected) {
      return;
    }
    const next = new Set(selectedSlotsRef.current);
    if (nextSelected) {
      next.add(key);
    } else {
      next.delete(key);
    }
    commitSelectedSlots(next);
  };

  const applyRangeToSnapshot = (
    baseSelectedSlots: Set<string>,
    dayKey: string,
    startRowIndex: number,
    endRowIndex: number,
    mode: 'add' | 'remove'
  ) => {
    const next = new Set(baseSelectedSlots);
    const from = Math.min(startRowIndex, endRowIndex);
    const to = Math.max(startRowIndex, endRowIndex);
    for (let index = from; index <= to; index += 1) {
      const row = rows[index];
      if (!row || !selectableTimes.has(row)) {
        continue;
      }
      const key = toProposedSlotKey(dayKey, row);
      if (mode === 'add') {
        next.add(key);
      } else {
        next.delete(key);
      }
    }
    return next;
  };

  const extendDragSelection = (dayKey: string, rowIndex: number) => {
    const dragState = dragStateRef.current;
    if (!dragState) {
      return;
    }
    let next: Set<string>;
    if (dragState.anchorDayKey === dayKey) {
      next = applyRangeToSnapshot(dragState.baseSelectedSlots, dayKey, dragState.anchorRowIndex, rowIndex, dragState.mode);
    } else {
      next = new Set(dragState.baseSelectedSlots);
      const row = rows[rowIndex];
      if (row && selectableTimes.has(row)) {
        const key = toProposedSlotKey(dayKey, row);
        if (dragState.mode === 'add') {
          next.add(key);
        } else {
          next.delete(key);
        }
      }
    }
    commitSelectedSlots(next);
    dragStateRef.current = {
      ...dragState,
      currentDayKey: dayKey,
      currentRowIndex: rowIndex
    };
  };

  const clearDragState = () => {
    if (dragPointerRef.current.target && dragPointerRef.current.pointerId !== null && dragPointerRef.current.target.hasPointerCapture?.(dragPointerRef.current.pointerId)) {
      try {
        dragPointerRef.current.target.releasePointerCapture(dragPointerRef.current.pointerId);
      } catch {
        // ignore release failures when the browser already ended the capture
      }
    }
    dragPointerRef.current = { target: null, pointerId: null };
    dragListenerCleanupRef.current?.();
    dragListenerCleanupRef.current = null;
    setDragging(false);
    dragStateRef.current = null;
    touchGestureRef.current = null;
  };

  const slotMetaFromElement = (element: Element | null): { dayKey: string; rowIndex: number } | null => {
    const slotElement = element?.closest<HTMLButtonElement>('[data-slot-key][data-slot-row-index]');
    if (!slotElement) {
      return null;
    }
    const slotKey = slotElement.dataset.slotKey;
    const rawRowIndex = slotElement.dataset.slotRowIndex;
    if (!slotKey || rawRowIndex === undefined) {
      return null;
    }
    const parsed = parseProposedSlotKey(slotKey);
    const rowIndex = Number.parseInt(rawRowIndex, 10);
    if (!parsed || Number.isNaN(rowIndex)) {
      return null;
    }
    return { dayKey: parsed.dayKey, rowIndex };
  };

  const attachGlobalDragListeners = () => {
    dragListenerCleanupRef.current?.();
    const handlePointerMove = (eventPointer: PointerEvent) => {
      if (!dragStateRef.current) {
        return;
      }
      if (typeof document.elementFromPoint !== 'function') {
        return;
      }
      const nextSlot = slotMetaFromElement(document.elementFromPoint(eventPointer.clientX, eventPointer.clientY));
      if (nextSlot) {
        extendDragSelection(nextSlot.dayKey, nextSlot.rowIndex);
      }
    };
    const handlePointerEnd = () => {
      clearDragState();
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerEnd);
    window.addEventListener('pointercancel', handlePointerEnd);
    dragListenerCleanupRef.current = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerEnd);
      window.removeEventListener('pointercancel', handlePointerEnd);
    };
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
            onPointerUp={clearDragState}
            onPointerCancel={clearDragState}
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
                  const rowIndex = rows.indexOf(row);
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
                      data-slot-key={key}
                      data-slot-row-index={rowIndex}
                      data-selected={selected ? 'true' : 'false'}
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
                        const mode: 'add' | 'remove' = selectedSlotsRef.current.has(key) ? 'remove' : 'add';
                        if (eventPointer.pointerType === 'mouse') {
                          eventPointer.preventDefault();
                          try {
                            eventPointer.currentTarget.setPointerCapture(eventPointer.pointerId);
                            dragPointerRef.current = { target: eventPointer.currentTarget, pointerId: eventPointer.pointerId };
                          } catch {
                            dragPointerRef.current = { target: null, pointerId: null };
                          }
                          setDragging(true);
                          dragStateRef.current = {
                            anchorDayKey: day.key,
                            anchorRowIndex: rowIndex,
                            currentDayKey: day.key,
                            currentRowIndex: rowIndex,
                            mode,
                            baseSelectedSlots: new Set(selectedSlotsRef.current)
                          };
                          attachGlobalDragListeners();
                          suppressClickRef.current = true;
                          extendDragSelection(day.key, rowIndex);
                          return;
                        }
                        touchGestureRef.current = {
                          active: true,
                          moved: false,
                          startX: eventPointer.clientX,
                          startY: eventPointer.clientY,
                          dayKey: day.key,
                          rowIndex,
                          mode
                        };
                        try {
                          eventPointer.currentTarget.setPointerCapture(eventPointer.pointerId);
                          dragPointerRef.current = { target: eventPointer.currentTarget, pointerId: eventPointer.pointerId };
                        } catch {
                          dragPointerRef.current = { target: null, pointerId: null };
                        }
                      }}
                      onPointerMove={(eventPointer) => {
                        const touchGesture = touchGestureRef.current;
                        if (!touchGesture || !touchGesture.active) {
                          return;
                        }
                        const deltaX = Math.abs(eventPointer.clientX - touchGesture.startX);
                        const deltaY = Math.abs(eventPointer.clientY - touchGesture.startY);
                        if (!touchGesture.moved && Math.max(deltaX, deltaY) < 6) {
                          return;
                        }
                        if (touchGesture.dayKey === day.key && touchGesture.rowIndex === rowIndex) {
                          touchGesture.moved = true;
                          return;
                        }
                        if (!touchGesture.moved) {
                          touchGesture.moved = true;
                          setDragging(true);
                          dragStateRef.current = {
                            anchorDayKey: touchGesture.dayKey,
                            anchorRowIndex: touchGesture.rowIndex,
                            currentDayKey: touchGesture.dayKey,
                            currentRowIndex: touchGesture.rowIndex,
                            mode: touchGesture.mode,
                            baseSelectedSlots: new Set(selectedSlotsRef.current)
                          };
                          attachGlobalDragListeners();
                          extendDragSelection(touchGesture.dayKey, touchGesture.rowIndex);
                        }
                        extendDragSelection(day.key, rowIndex);
                      }}
                      onPointerEnter={() => {
                        if (dragStateRef.current) {
                          extendDragSelection(day.key, rowIndex);
                        }
                      }}
                      onPointerUp={(eventPointer) => {
                        if (eventPointer.pointerType === 'mouse') {
                          clearDragState();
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
                            toggleSlot(day.key, row, selectedSlotsRef.current.has(key) ? 'remove' : 'add');
                          }
                          clearDragState();
                          suppressClickRef.current = true;
                          window.setTimeout(() => {
                            suppressClickRef.current = false;
                          }, 0);
                        }
                      }}
                      onPointerCancel={() => {
                        clearDragState();
                      }}
                      onClick={() => {
                        if (!selectable) {
                          return;
                        }
                        if (suppressClickRef.current) {
                          return;
                        }
                        toggleSlot(day.key, row, selectedSlotsRef.current.has(key) ? 'remove' : 'add');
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
