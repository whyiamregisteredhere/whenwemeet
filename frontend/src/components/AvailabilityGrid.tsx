import { Fragment, useMemo, useRef, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';

import { getIntlLocale, useI18n } from '../lib/i18n';
import type { EventRecord, EventSlot, HeatmapSlot } from '../types/api';
import { buildGridModelFromSlots } from '../lib/timezone';

type SlotVoteState = 'none' | 'available' | 'if_needed' | 'cannot_make';

type Props = {
  event: EventRecord;
  eventSlots: EventSlot[];
  participantTimezone: string;
  eventLengthLabel?: string;
  showContextMeta?: boolean;
  compactChrome?: boolean;
  selectedSlots: Set<string>;
  ifNeededSlots: Set<string>;
  cannotMakeSlots: Set<string>;
  heatmap: HeatmapSlot[];
  participantCount: number;
  isEventLocked: boolean;
  isReadOnly?: boolean;
  stickyVoteBrush?: boolean;
  focusMode?: 'all' | 'best';
  onSetSlot: (slotStartUTC: string, nextState: SlotVoteState) => void;
  lockedSlotStartUTCList?: string[];
};

type SlotCounts = {
  total: number;
  score: number;
  available: number;
  ifNeeded: number;
  cannotMake: number;
};

function slotScore(available: number, ifNeeded: number, cannotMake: number, participantCount: number): number {
  // Main objective: maximize hard "can make" overlap.
  // Secondary: if-needed capacity. Last tie-break: fewer cannot-make votes.
  const normalizedParticipants = Math.max(1, participantCount);
  return available * 100 + ifNeeded * 10 - cannotMake * (1 / normalizedParticipants);
}

export function AvailabilityGrid({
  event,
  eventSlots,
  participantTimezone,
  eventLengthLabel,
  showContextMeta = true,
  compactChrome = false,
  selectedSlots,
  ifNeededSlots,
  cannotMakeSlots,
  heatmap,
  participantCount,
  isEventLocked,
  isReadOnly = false,
  stickyVoteBrush = false,
  focusMode = 'all',
  onSetSlot,
  lockedSlotStartUTCList = []
}: Props) {
  const { locale, pick } = useI18n();
  const allowIfNeeded = event.allow_if_needed;
  const slotLengthMinutes = event.slot_duration_minutes || 30;
  const eventLengthDisplay = eventLengthLabel || `${slotLengthMinutes} ${pick('min', 'хв')}`;
  const eventTimezoneMatchesParticipant = event.event_timezone === participantTimezone;
  const grid = useMemo(
    () => buildGridModelFromSlots(eventSlots, participantTimezone, getIntlLocale(locale)),
    [eventSlots, participantTimezone, locale]
  );
  const heatmapBySlot = useMemo(() => new Map(heatmap.map((slot) => [slot.slot_start_utc, slot])), [heatmap]);
  const scoreBounds = useMemo(() => {
    if (heatmap.length === 0) {
      return { minScore: 0, maxScore: 0 };
    }
    return heatmap.reduce(
      (acc, slot) => {
        const available = slot.available_count ?? Math.max(0, (slot.count ?? 0) - (slot.if_needed_count ?? 0));
        const ifNeeded = slot.if_needed_count ?? 0;
        const cannotMake = slot.cannot_make_count ?? 0;
        const score = slotScore(available, ifNeeded, cannotMake, participantCount);
        return {
          minScore: Math.min(acc.minScore, score),
          maxScore: Math.max(acc.maxScore, score)
        };
      },
      { minScore: Number.POSITIVE_INFINITY, maxScore: Number.NEGATIVE_INFINITY }
    );
  }, [heatmap, participantCount]);
  const { minScore, maxScore } = scoreBounds;
  const maxAvailable = useMemo(() => {
    return heatmap.reduce((max, slot) => {
      const total = slot.count ?? 0;
      const available = slot.available_count ?? Math.max(0, total - (slot.if_needed_count ?? 0));
      return available > max ? available : max;
    }, 0);
  }, [heatmap]);

  const [dragging, setDragging] = useState(false);
  const [dragTarget, setDragTarget] = useState<SlotVoteState>('available');
  const [voteBrush, setVoteBrush] = useState<'available' | 'if_needed' | 'cannot_make'>('available');

  const [currentDayIndex, setCurrentDayIndex] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const getNextCycleState = (current: SlotVoteState): SlotVoteState => {
    const cycle: SlotVoteState[] = allowIfNeeded
      ? ['none', 'available', 'if_needed', 'cannot_make']
      : ['none', 'available', 'cannot_make'];
    return cycle[(cycle.indexOf(current) + 1) % cycle.length];
  };

  const legendCounts = useMemo(() => {
    if (maxAvailable <= 0) {
      return [0];
    }
    if (maxAvailable <= 8) {
      return Array.from({ length: maxAvailable + 1 }, (_, index) => index);
    }
    const candidates = [
      0,
      1,
      Math.round(maxAvailable * 0.25),
      Math.round(maxAvailable * 0.5),
      Math.round(maxAvailable * 0.75),
      maxAvailable
    ].map((value) => Math.max(0, Math.min(maxAvailable, value))
    );
    return [...new Set(candidates)].sort((a, b) => a - b);
  }, [maxAvailable]);

  const bestThreshold = useMemo(() => {
    if (maxScore <= minScore) {
      return minScore;
    }
    return minScore + (maxScore - minScore) * 0.7;
  }, [minScore, maxScore]);
  const showLockedLegend = isEventLocked || lockedSlotStartUTCList.length > 0;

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
      return { total: 0, score: 0, available: 0, ifNeeded: 0, cannotMake: 0 };
    }
    const total = row.count ?? 0;
    const available = row.available_count ?? Math.max(0, total - (row.if_needed_count ?? 0));
    const ifNeeded = row.if_needed_count ?? 0;
    const cannotMake = row.cannot_make_count ?? 0;
    return {
      total,
      score: slotScore(available, ifNeeded, cannotMake, participantCount),
      available,
      ifNeeded,
      cannotMake
    };
  };

  const getSelectedState = (slotStartUTC: string): SlotVoteState => {
    if (selectedSlots.has(slotStartUTC)) {
      return 'available';
    }
    if (ifNeededSlots.has(slotStartUTC)) {
      return 'if_needed';
    }
    if (cannotMakeSlots.has(slotStartUTC)) {
      return 'cannot_make';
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
    if (maxScore <= minScore) {
      return '#f6f7f3';
    }
    const normalized = (score - minScore) / (maxScore - minScore);
    // Higher availability should appear visually darker.
    const lightness = 92 - normalized * 62;
    return `hsl(172 78% ${lightness.toFixed(1)}%)`;
  };

  const legendColorForCount = (count: number): string => {
    return slotBackground(slotScore(count, 0, 0, participantCount));
  };

  const countTextClass = (score: number): string => {
    if (maxScore <= minScore) {
      return 'text-slate-500';
    }
    const normalized = (score - minScore) / (maxScore - minScore);
    return normalized >= 0.45 ? 'text-white drop-shadow-sm' : 'text-teal-900';
  };

  return (
    <div
      data-testid="availability-grid-surface"
      className="defer-render overflow-hidden rounded-2xl border border-emerald-100 bg-white p-3 shadow-panel"
      style={{ overflowAnchor: 'none' }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      {showContextMeta &&
        (compactChrome ? (
          <div className="mb-3 flex flex-wrap gap-2 text-[11px] text-slate-700">
            <span className="inline-flex items-center rounded-full border border-emerald-100 bg-canvas/60 px-2 py-1">
              {pick('Times shown in', 'Час показано в')}: {participantTimezone}
            </span>
            {!eventTimezoneMatchesParticipant && (
              <span className="inline-flex items-center rounded-full border border-emerald-100 bg-canvas/60 px-2 py-1">
                {pick('Event timezone', 'Часовий пояс події')}: {event.event_timezone}
              </span>
            )}
          </div>
        ) : (
          <div className="mb-3 grid gap-1 text-xs text-slate-600 sm:grid-cols-3 sm:gap-3">
            <p>{pick('Event timezone', 'Часовий пояс події')}: {event.event_timezone}</p>
            <p>{pick('Your timezone', 'Ваш часовий пояс')}: {participantTimezone}</p>
            <p>{pick('Event length', 'Тривалість події')}: {eventLengthDisplay}</p>
          </div>
        ))}
      {!compactChrome && (
        <div className="mb-3 flex flex-wrap gap-2 text-[11px]">
          {!isReadOnly && (
            <>
              <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
                <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-teal-500" />
                {pick('You selected', 'Ви обрали')}
              </span>
              {allowIfNeeded && (
                <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
                  <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-amber-400" />
                  {pick('If needed', 'Якщо потрібно')}
                </span>
              )}
              <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
                <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-rose-400" />
                {pick("You can't make", 'Ви не можете')}
              </span>
            </>
          )}
          {showLockedLegend && (
            <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
              <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-amber-300" />
              {pick('Locked final time', 'Зафіксований фінальний час')}
            </span>
          )}
          <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
            <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-emerald-300" />
            {pick('Darker means more people available', 'Темніше = більше людей можуть')}
          </span>
          <span className="legend-chip inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-1 text-slate-700">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-300 bg-white text-[9px] text-slate-500">
              P
            </span>
            {pick('Number shows people who can make it', 'Число = люди, які можуть')}
          </span>
        </div>
      )}
      {!isReadOnly && !isEventLocked && !compactChrome && (
        <div
          className={`mb-3 rounded-lg border border-emerald-100 bg-canvas/50 p-2 ${
            stickyVoteBrush ? 'sticky top-2 z-20 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-canvas/80' : ''
          }`}
        >
          <p className="text-[11px] font-semibold text-slate-700">{pick('Paint vote type', 'Оберіть тип голосу')}</p>
          <div className="mt-2 inline-flex w-full max-w-xs rounded-lg border border-emerald-200 bg-white p-1">
            <button
              type="button"
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                voteBrush === 'available' ? 'bg-emerald-700 text-white' : 'text-slate-700'
              }`}
              onClick={() => setVoteBrush('available')}
            >
              {pick('Can make', 'Можу')}
            </button>
            {allowIfNeeded && (
              <button
                type="button"
                className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                  voteBrush === 'if_needed' ? 'bg-amber-500 text-white' : 'text-slate-700'
                }`}
                onClick={() => setVoteBrush('if_needed')}
              >
                {pick('If needed', 'Якщо потрібно')}
              </button>
            )}
            <button
              type="button"
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                voteBrush === 'cannot_make' ? 'bg-rose-600 text-white' : 'text-slate-700'
              }`}
              onClick={() => setVoteBrush('cannot_make')}
            >
              {pick("Can't make", 'Не можу')}
            </button>
          </div>
        </div>
      )}
      {!compactChrome && (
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
                <span className="h-3 w-3 rounded-sm border border-emerald-200" style={{ backgroundColor: legendColorForCount(count) }} />
                <span className="inline-flex items-center gap-1">
                  <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-slate-300 text-[8px] text-slate-500">P</span>
                  {count}/{participantCount || 0}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {compactChrome ? (
        /* ── Mobile: day-by-day card view with tap-to-cycle ── */
        <div>
          {!isReadOnly && !isEventLocked && (
            <div className="mb-3 rounded-lg border border-emerald-100 bg-canvas/50 p-2">
              <p className="text-[11px] text-slate-600">
                {allowIfNeeded
                  ? pick(
                      'Tap a slot to cycle: ✓ Can make → ~ If needed → × Can\'t make → clear',
                      'Натисніть на слот: ✓ Можу → ~ Якщо потрібно → × Не можу → очистити'
                    )
                  : pick(
                      'Tap a slot to cycle: ✓ Can make → × Can\'t make → clear',
                      'Натисніть на слот: ✓ Можу → × Не можу → очистити'
                    )}
              </p>
            </div>
          )}
          {/* Day navigator */}
          <div className="mb-2 flex items-center justify-between rounded-xl border border-emerald-100 bg-canvas/50 px-2 py-2">
            <button
              type="button"
              disabled={currentDayIndex === 0}
              onClick={() => setCurrentDayIndex((i) => Math.max(0, i - 1))}
              className="rounded-lg px-3 py-1.5 text-lg font-bold text-accent disabled:opacity-20"
              aria-label={pick('Previous day', 'Попередній день')}
            >
              ‹
            </button>
            <span className="text-sm font-semibold text-ink">{grid.days[currentDayIndex]?.label}</span>
            <button
              type="button"
              disabled={currentDayIndex === grid.days.length - 1}
              onClick={() => setCurrentDayIndex((i) => Math.min(grid.days.length - 1, i + 1))}
              className="rounded-lg px-3 py-1.5 text-lg font-bold text-accent disabled:opacity-20"
              aria-label={pick('Next day', 'Наступний день')}
            >
              ›
            </button>
          </div>
          {/* Dot indicators */}
          {grid.days.length > 1 && (
            <div className="mb-3 flex justify-center gap-1.5">
              {grid.days.map((day, i) => (
                <button
                  key={day.key}
                  type="button"
                  onClick={() => setCurrentDayIndex(i)}
                  className={`h-2 w-2 rounded-full transition-colors ${i === currentDayIndex ? 'bg-accent' : 'bg-emerald-200'}`}
                  aria-label={day.label}
                />
              ))}
            </div>
          )}
          {/* Slot list for current day */}
          <div
            className="space-y-1.5"
            onTouchStart={(e) => {
              touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
            }}
            onTouchEnd={(e) => {
              if (!touchStartRef.current) return;
              const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
              const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
              if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 50) {
                if (dx > 0) setCurrentDayIndex((i) => Math.max(0, i - 1));
                else setCurrentDayIndex((i) => Math.min(grid.days.length - 1, i + 1));
              }
              touchStartRef.current = null;
            }}
          >
            {grid.rowTimes.map((row) => {
              const day = grid.days[currentDayIndex];
              if (!day) return null;
              const slotStartUTC = matrix[`${day.key}|${row.key}`];
              if (!slotStartUTC) return null;

              const counts = getSlotCounts(slotStartUTC);
              const selectedState = getSelectedState(slotStartUTC);
              const locked = lockedSlotStartUTCList.includes(slotStartUTC);
              const localLabel = formatTimeRange(slotStartUTC);
              const isBestFocused = counts.score >= bestThreshold;
              const isDimmed = focusMode === 'best' && !locked && selectedState === 'none' && !isBestFocused;

              let cellClass =
                'flex w-full items-center justify-between rounded-xl px-4 py-3 text-left transition-colors';
              let cellStyle: React.CSSProperties = {};
              let stateIcon: React.ReactNode = null;

              if (locked) {
                cellClass += ' border-2 border-amber-400 bg-amber-200';
              } else if (selectedState === 'available') {
                cellClass += ' border-2 border-teal-700';
                cellStyle = { backgroundColor: slotBackground(counts.score) };
                stateIcon = <span className="text-xs font-bold text-teal-800">✓ {pick('Can make', 'Можу')}</span>;
              } else if (selectedState === 'if_needed') {
                cellClass += ' border-2 border-amber-500';
                cellStyle = { backgroundColor: '#fef3c7' };
                stateIcon = <span className="text-xs font-bold text-amber-700">~ {pick('If needed', 'Якщо потрібно')}</span>;
              } else if (selectedState === 'cannot_make') {
                cellClass += ' border-2 border-rose-600';
                cellStyle = { backgroundColor: '#fee2e2' };
                stateIcon = <span className="text-xs font-bold text-rose-700">× {pick("Can't make", 'Не можу')}</span>;
              } else {
                cellClass += ' border border-emerald-200';
                cellStyle = { backgroundColor: slotBackground(counts.score) };
              }
              if (isDimmed) cellClass += ' opacity-30';

              const countClass = locked
                ? 'text-amber-900'
                : selectedState === 'available'
                  ? 'text-white drop-shadow-sm'
                  : selectedState === 'if_needed'
                    ? 'text-amber-900'
                    : selectedState === 'cannot_make'
                      ? 'text-rose-700'
                      : countTextClass(counts.score);

              return (
                <button
                  key={row.key}
                  type="button"
                  className={cellClass}
                  style={cellStyle}
                  disabled={isEventLocked || isReadOnly}
                  onClick={() => {
                    if (isEventLocked || isReadOnly) return;
                    const nextState = getNextCycleState(selectedState);
                    onSetSlot(slotStartUTC, nextState);
                  }}
                >
                  <span className="text-sm font-medium text-ink">{localLabel}</span>
                  <span className="flex items-center gap-2">
                    {stateIcon}
                    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${countClass}`}>
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-[8px] font-semibold leading-none">
                        P
                      </span>
                      {counts.available}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* ── Desktop: standard CSS Grid with brush + drag ── */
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
                const locked = lockedSlotStartUTCList.includes(slotStartUTC);
                const isBestFocused = counts.score >= bestThreshold;
                const isDimmed = focusMode === 'best' && !locked && selectedState === 'none' && !isBestFocused;

                let className = compactChrome
                  ? 'relative flex h-20 min-h-[72px] max-h-[72px] flex-col items-end justify-between rounded-md border pb-1 pr-1 transition touch-none'
                  : 'relative flex h-16 min-h-[64px] max-h-[64px] flex-col items-end justify-between rounded-md border pb-0.5 pr-1 transition touch-none';
                if (locked) {
                  className += ' border-amber-400 bg-amber-200';
                } else if (selectedState === 'available') {
                  className += ' border-2 border-teal-700';
                } else if (selectedState === 'if_needed') {
                  className += ' border-2 border-amber-500';
                } else if (selectedState === 'cannot_make') {
                  className += ' border-2 border-rose-600';
                } else {
                  className += ' border border-emerald-200';
                }
                if (isDimmed) {
                  className += ' opacity-30';
                }
                const countClass = locked
                  ? 'text-amber-900'
                  : selectedState === 'available'
                    ? 'text-white drop-shadow-sm'
                    : selectedState === 'if_needed'
                      ? 'text-amber-900'
                    : selectedState === 'cannot_make'
                      ? 'text-rose-700'
                      : countTextClass(counts.score);
                const titleText = allowIfNeeded
                  ? `${counts.available} ${pick('can make', 'можуть')}, ${counts.ifNeeded} ${pick('if needed', 'якщо потрібно')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}, ${participantCount} ${pick('participants', 'учасників')}`
                  : `${counts.available} ${pick('can make', 'можуть')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}, ${participantCount} ${pick('participants', 'учасників')}`;

                return (
                  <button
                    key={`${day.key}-${row.key}`}
                    type="button"
                    aria-label={`${day.label} ${localLabel}`}
                    className={className}
                    disabled={isEventLocked || isReadOnly}
                    title={titleText}
                    style={
                      locked
                        ? undefined
                        : selectedState === 'cannot_make'
                        ? { backgroundColor: '#fee2e2' }
                        : selectedState === 'if_needed'
                          ? { backgroundColor: '#fef3c7' }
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
                      const nextState: SlotVoteState = current === voteBrush ? 'none' : voteBrush;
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
                    onClick={(eventClick) => eventClick.currentTarget.blur()}
                  >
                    <span style={{ minHeight: 16, display: 'block', height: 16, lineHeight: '16px', width: '100%' }}>
                      {selectedState === 'available' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-teal-900">✓</span>
                      ) : selectedState === 'if_needed' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-amber-700">~</span>
                      ) : selectedState === 'cannot_make' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-[10px] font-bold text-rose-700">×</span>
                      ) : null}
                    </span>
                    <span className={`pointer-events-none block h-4 text-[10px] font-semibold ${countClass}`} style={{ minHeight: 16, lineHeight: '16px' }}>
                      {isDimmed ? (
                        '·'
                      ) : (
                        <span className="inline-flex items-center gap-1">
                          <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-current text-[7px] font-semibold leading-none">
                            P
                          </span>
                          {counts.available}
                        </span>
                      )}
                    </span>
                    <span className="sr-only">
                      {allowIfNeeded
                        ? `${counts.available} ${pick('can make', 'можуть')}, ${counts.ifNeeded} ${pick('if needed', 'якщо потрібно')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}`
                        : `${counts.available} ${pick('can make', 'можуть')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}`}
                    </span>
                  </button>
                );
              })}
            </Fragment>
          );
        })}
        </div>
      )}
    </div>
  );
}
