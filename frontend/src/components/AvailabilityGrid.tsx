import { Fragment, useMemo, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';

import { getDateFnsLocale, useI18n } from '../lib/i18n';
import type { EventRecord, EventSlot, HeatmapSlot } from '../types/api';
import { buildGridModelFromSlots, formatTimeInTimezone } from '../lib/timezone';

type SlotVoteState = 'none' | 'available';

type Props = {
  event: EventRecord;
  eventSlots: EventSlot[];
  participantTimezone: string;
  selectedSlots: Set<string>;
  heatmap: HeatmapSlot[];
  participantCount: number;
  isEventLocked: boolean;
  isReadOnly?: boolean;
  focusMode?: 'all' | 'best';
  onSetSlot: (slotStartUTC: string, nextState: SlotVoteState) => void;
  lockedSlotStartUTC: string | null;
};

type SlotCounts = {
  total: number;
  score: number;
};
type ActiveSlotDetails = {
  slotStartUTC: string;
  label: string;
  total: number;
  percent: number;
};

function slotScore(total: number): number {
  return total;
}

export function AvailabilityGrid({
  event,
  eventSlots,
  participantTimezone,
  selectedSlots,
  heatmap,
  participantCount,
  isEventLocked,
  isReadOnly = false,
  focusMode = 'all',
  onSetSlot,
  lockedSlotStartUTC
}: Props) {
  const { locale, pick } = useI18n();
  const slotLengthMinutes = event.slot_duration_minutes || 30;
  const grid = useMemo(() => buildGridModelFromSlots(eventSlots, participantTimezone), [eventSlots, participantTimezone]);
  const heatmapBySlot = useMemo(() => new Map(heatmap.map((slot) => [slot.slot_start_utc, slot])), [heatmap]);
  const maxScore = useMemo(
    () =>
      heatmap.reduce((max, slot) => {
        const score = slotScore(slot.count);
        return score > max ? score : max;
      }, 0),
    [heatmap]
  );
  const maxCount = useMemo(() => heatmap.reduce((max, slot) => (slot.count > max ? slot.count : max), 0), [heatmap]);

  const [dragging, setDragging] = useState(false);
  const [dragTarget, setDragTarget] = useState<SlotVoteState>('available');
  const [activeSlotDetails, setActiveSlotDetails] = useState<ActiveSlotDetails | null>(null);

  const legendCounts = useMemo(() => {
    if (maxCount <= 0) {
      return [0];
    }
    if (maxCount <= 8) {
      return Array.from({ length: maxCount + 1 }, (_, index) => index);
    }
    const candidates = [0, 1, Math.round(maxCount * 0.25), Math.round(maxCount * 0.5), Math.round(maxCount * 0.75), maxCount].map(
      (value) => Math.max(0, Math.min(maxCount, value))
    );
    return [...new Set(candidates)].sort((a, b) => a - b);
  }, [maxCount]);

  const bestThreshold = useMemo(() => {
    if (maxScore <= 0) {
      return 1;
    }
    return Math.max(1, maxScore * 0.7);
  }, [maxScore]);

  const rowCount = grid.rowTimes.length;
  const colCount = grid.days.length;
  const matrix: Record<string, string> = {};
  for (const cell of grid.cells) {
    matrix[`${cell.dayKey}|${cell.timeKey}`] = cell.slotStartUTC;
  }

  const formatTimeRange = (slotStartUTC: string): string => {
    const start = new Date(slotStartUTC);
    const end = new Date(start.getTime() + slotLengthMinutes * 60_000);
    const startLabel = formatInTimeZone(start, participantTimezone, 'HH:mm');
    const endLabel = formatInTimeZone(end, participantTimezone, 'HH:mm');
    return `${startLabel}-${endLabel}`;
  };

  const getSlotCounts = (slotStartUTC: string): SlotCounts => {
    const row = heatmapBySlot.get(slotStartUTC);
    if (!row) {
      return { total: 0, score: 0 };
    }
    return {
      total: row.count,
      score: slotScore(row.count)
    };
  };

  const getSelectedState = (slotStartUTC: string): SlotVoteState => {
    if (selectedSlots.has(slotStartUTC)) {
      return 'available';
    }
    return 'none';
  };

  const applySlot = (slotStartUTC: string, nextState: SlotVoteState) => {
    if (isEventLocked || isReadOnly) {
      return;
    }
    const currentState = getSelectedState(slotStartUTC);
    if (currentState !== nextState) {
      onSetSlot(slotStartUTC, nextState);
    }
  };

  const slotBackground = (score: number): string => {
    if (score <= 0 || maxScore <= 0) {
      return '#f6f7f3';
    }
    const normalized = score / maxScore;
    const alpha = 0.12 + normalized * 0.76;
    return `rgba(15, 118, 110, ${alpha.toFixed(3)})`;
  };

  const countTextClass = (score: number): string => {
    if (score <= 0 || maxScore <= 0) {
      return 'text-slate-500';
    }
    const normalized = score / maxScore;
    return normalized >= 0.45 ? 'text-white drop-shadow-sm' : 'text-teal-900';
  };

  const setTappedDetails = (slotStartUTC: string, total: number) => {
    const start = new Date(slotStartUTC);
    const end = new Date(start.getTime() + slotLengthMinutes * 60_000);
    const dayLabel = formatInTimeZone(start, participantTimezone, 'EEE d MMM', {
      locale: getDateFnsLocale(locale)
    });
    const startLabel = formatInTimeZone(start, participantTimezone, 'HH:mm');
    const endLabel = formatInTimeZone(end, participantTimezone, 'HH:mm');
    const percent = participantCount > 0 ? Math.round((total / participantCount) * 100) : 0;
    setActiveSlotDetails({
      slotStartUTC,
      label: `${dayLabel} ${startLabel}-${endLabel}`,
      total,
      percent
    });
  };

  return (
    <div
      className="overflow-hidden rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
      style={{ overflowAnchor: 'none' }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      <div className="mb-3 grid gap-1 text-xs text-slate-600 sm:grid-cols-3 sm:gap-3">
        <p>{pick('Event timezone', 'Часовий пояс події')}: {event.event_timezone}</p>
        <p>{pick('Your timezone', 'Ваш часовий пояс')}: {participantTimezone}</p>
        <p>{pick('Event length', 'Тривалість події')}: {slotLengthMinutes} {pick('min', 'хв')}</p>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 text-[11px]">
        {!isReadOnly && (
          <>
            <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
              <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-teal-500" />
              {pick('You selected', 'Ви обрали')}
            </span>
          </>
        )}
        <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
          <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-amber-300" />
          {pick('Locked final time', 'Зафіксований фінальний час')}
        </span>
        <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
          <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-emerald-300" />
          {pick('Brighter means more people available', 'Яскравіше = більше людей можуть')}
        </span>
      </div>
      <div className="mb-3 rounded-lg border border-emerald-100 bg-canvas/70 px-2 py-2">
        <p className="mb-1 text-[11px] font-semibold text-slate-600">{pick('Response heatmap', 'Теплокарта відповідей')}</p>
        {focusMode === 'best' && maxScore > 0 && (
          <p className="mb-2 text-[11px] text-slate-500">
            {pick('Best-only mode highlights slots with stronger consensus.', 'Режим "лише найкращі" підсвічує слоти з кращим консенсусом.')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {legendCounts.map((count) => (
            <span key={count} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600">
              <span className="h-3 w-3 rounded-sm border border-emerald-200" style={{ backgroundColor: slotBackground(count) }} />
              <span>
                {count}/{participantCount || 0}
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="grid gap-1" style={{ gridTemplateColumns: `64px repeat(${colCount}, minmax(0, 1fr))` }}>
        <div />
        {grid.days.map((day) => (
          <div key={day.key} className="rounded-md bg-soft px-1 py-1 text-center text-[10px] font-semibold text-ink sm:text-xs">
            {day.label}
          </div>
        ))}

        {Array.from({ length: rowCount }).map((_, rowIndex) => {
          const row = grid.rowTimes[rowIndex];
          const firstDayWithSlot = grid.days.find((day) => matrix[`${day.key}|${row.key}`]);
          const firstSlot = firstDayWithSlot ? matrix[`${firstDayWithSlot.key}|${row.key}`] : undefined;
          const localLabel = firstSlot ? formatTimeRange(firstSlot) : row.label;

          return (
            <Fragment key={`row-${row.key}`}>
              <div className="flex items-center justify-end pr-1 text-[10px] font-medium text-slate-500 sm:text-xs">{localLabel}</div>
              {grid.days.map((day) => {
                const slotStartUTC = matrix[`${day.key}|${row.key}`];
                if (!slotStartUTC) {
                  return <div key={`${day.key}-${row.key}`} className="h-10 rounded-md border border-transparent bg-transparent" />;
                }

                const counts = getSlotCounts(slotStartUTC);
                const selectedState = getSelectedState(slotStartUTC);
                const locked = lockedSlotStartUTC === slotStartUTC;
                const isBestFocused = counts.score >= bestThreshold;
                const isDimmed = focusMode === 'best' && !locked && selectedState === 'none' && !isBestFocused;

                let className = 'relative flex flex-col justify-between items-end h-16 min-h-[64px] max-h-[64px] rounded-md border pb-0.5 pr-1 transition touch-none';
                if (locked) {
                  className += ' border-amber-400 bg-amber-200';
                } else if (selectedState === 'available') {
                  className += ' border-2 border-teal-700';
                } else {
                  className += ' border border-emerald-200';
                }
                if (isDimmed) {
                  className += ' opacity-30';
                }
                if (activeSlotDetails?.slotStartUTC === slotStartUTC) {
                  className += ' ring-2 ring-accent ring-offset-1';
                }

                const countClass = locked
                  ? 'text-amber-900'
                  : selectedState === 'available'
                    ? 'text-white drop-shadow-sm'
                    : countTextClass(counts.score);

                return (
                  <button
                    key={`${day.key}-${row.key}`}
                    type="button"
                    aria-label={`${day.label} ${localLabel}`}
                    className={className}
                    disabled={isEventLocked || isReadOnly}
                    title={`${counts.total} ${pick('available', 'доступно')}, ${participantCount} ${pick('participants', 'учасників')}`}
                    style={
                      locked
                        ? undefined
                        : {
                            backgroundColor: slotBackground(counts.score)
                          }
                    }
                    tabIndex={-1}
                    onPointerDown={(eventPointer) => {
                      if (isEventLocked || isReadOnly) {
                        return;
                      }
                      eventPointer.preventDefault();
                      const current = getSelectedState(slotStartUTC);
                      const nextState: SlotVoteState = current === 'available' ? 'none' : 'available';
                      setDragTarget(nextState);
                      setDragging(true);
                      applySlot(slotStartUTC, nextState);
                    }}
                    onPointerEnter={() => {
                      if (dragging) {
                        applySlot(slotStartUTC, dragTarget);
                      }
                    }}
                    onPointerUp={() => {
                      setDragging(false);
                    }}
                    onClick={event => {
                      setTappedDetails(slotStartUTC, counts.total);
                      event.currentTarget.blur();
                    }}
                  >
                    {/* Always reserve space for checkmark */}
                    <span style={{ minHeight: 16, display: 'block', height: 16, lineHeight: '16px', width: '100%' }}>
                      {selectedState === 'available' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-teal-900">✓</span>
                      ) : null}
                    </span>
                    {/* Always reserve space for count */}
                    <span className={`pointer-events-none text-[10px] font-semibold ${countClass} block h-4`} style={{ minHeight: 16, lineHeight: '16px' }}>
                      {isDimmed ? '·' : counts.total}
                    </span>
                    <span className="sr-only">{counts.total} {pick('available', 'доступно')}</span>
                  </button>
                );
              })}
            </Fragment>
          );
        })}
      </div>

      <div className="mt-3 rounded-lg border border-emerald-100 bg-canvas/70 px-2 py-2">
        <p className="text-[11px] font-semibold text-slate-600">{pick('Slot details', 'Деталі слота')}</p>
        {activeSlotDetails ? (
          <p className="mt-1 text-[11px] text-slate-700">
            {activeSlotDetails.label} - {activeSlotDetails.total}/{participantCount || 0} ({activeSlotDetails.percent}%)
          </p>
        ) : (
          <p className="mt-1 text-[11px] text-slate-500">{pick('Tap a slot to view details.', 'Натисніть на слот, щоб переглянути деталі.')}</p>
        )}
      </div>
    </div>
  );
}
