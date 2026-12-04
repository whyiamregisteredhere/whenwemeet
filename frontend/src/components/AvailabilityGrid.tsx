import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatInTimeZone } from 'date-fns-tz';

import { getIntlLocale, useI18n } from '../lib/i18n';
import type { EventRecord, EventSlot, HeatmapSlot } from '../types/api';
import { buildGridModelFromSlots } from '../lib/timezone';

const ONBOARDING_KEY = 'whenwemeet_grid_onboarded';
const DARK_TEXT_LIGHTNESS_THRESHOLD = 42;
const MIN_DESKTOP_COLUMN_PX = 48;
function hasSeenOnboarding(): boolean {
  try { return localStorage.getItem(ONBOARDING_KEY) === '1'; } catch { return false; }
}
function markOnboardingSeen(): void {
  try { localStorage.setItem(ONBOARDING_KEY, '1'); } catch { /* noop */ }
}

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
  interactionLocked?: boolean;
  interactionLockedMessage?: string | null;
  onBlockedInteraction?: () => void;
  stickyVoteBrush?: boolean;
  focusMode?: 'all' | 'best';
  onSetSlot: (slotStartUTC: string, nextState: SlotVoteState) => void;
  onSetManySlots?: (updates: Array<{ slotStartUTC: string; nextState: SlotVoteState }>) => void;
  lockedSlotStartUTCList?: string[];
  highlightedSlotStartUTC?: string | null;
  highlightedSlotNonce?: number;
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

export const AvailabilityGrid = memo(function AvailabilityGrid({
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
  interactionLocked = false,
  interactionLockedMessage = null,
  onBlockedInteraction,
  stickyVoteBrush = false,
  focusMode = 'all',
  onSetSlot,
  onSetManySlots,
  lockedSlotStartUTCList = [],
  highlightedSlotStartUTC = null,
  highlightedSlotNonce = 0
}: Props) {
  const { locale, pick } = useI18n();
  const allowIfNeeded = event.allow_if_needed;
  const slotLengthMinutes = event.slot_duration_minutes || 30;
  const eventLengthDisplay = eventLengthLabel || `${slotLengthMinutes} ${pick('min', 'хв')}`;
  const eventTimezoneMatchesParticipant = event.event_timezone === participantTimezone;
  const grid = useMemo(
    () => buildGridModelFromSlots(eventSlots, participantTimezone, getIntlLocale(locale), event.event_type),
    [eventSlots, participantTimezone, locale, event.event_type]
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
  const lastPaintRef = useRef<{ slotStart: string; previousState: SlotVoteState }[]>([]);
  const currentPaintRef = useRef<{ slotStart: string; previousState: SlotVoteState }[]>([]);

  const [currentDayIndex, setCurrentDayIndex] = useState(0);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [activeHighlightedSlotStartUTC, setActiveHighlightedSlotStartUTC] = useState<string | null>(null);
  const focusCellRef = useRef<[number, number]>([0, 0]);
  // Touch votes on click, which the browser does not fire when the finger scrolled.
  const lastPointerTypeRef = useRef<string>('mouse');

  useEffect(() => {
    if (!isReadOnly && !isEventLocked && !hasSeenOnboarding()) {
      const timer = setTimeout(() => setShowOnboarding(true), 800);
      return () => clearTimeout(timer);
    }
  }, [isReadOnly, isEventLocked]);

  // Ctrl+Z / Cmd+Z undo for last paint stroke
  useEffect(() => {
    if (isReadOnly || isEventLocked) return;
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !e.shiftKey) {
        const ops = lastPaintRef.current;
        if (ops.length === 0) return;
        e.preventDefault();
        for (const op of ops) {
          onSetSlot(op.slotStart, op.previousState);
        }
        lastPaintRef.current = [];
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isReadOnly, isEventLocked, onSetSlot]);

  const getNextCycleState = useCallback((current: SlotVoteState): SlotVoteState => {
    const cycle: SlotVoteState[] = allowIfNeeded
      ? ['none', 'available', 'if_needed', 'cannot_make']
      : ['none', 'available', 'cannot_make'];
    return cycle[(cycle.indexOf(current) + 1) % cycle.length];
  }, [allowIfNeeded]);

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
  const matrix: Record<string, string> = useMemo(() => {
    const m: Record<string, string> = {};
    for (const cell of grid.cells) {
      m[`${cell.dayKey}|${cell.timeKey}`] = cell.slotStartUTC;
    }
    return m;
  }, [grid.cells]);
  const lockedSlotSet = useMemo(() => new Set(lockedSlotStartUTCList), [lockedSlotStartUTCList]);

  const getSelectedState = useCallback((slotStartUTC: string): SlotVoteState => {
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
  }, [selectedSlots, ifNeededSlots, cannotMakeSlots]);

  const gridRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!highlightedSlotStartUTC) {
      return;
    }
    const index = grid.days.findIndex((day) => grid.rowTimes.some((row) => matrix[`${day.key}|${row.key}`] === highlightedSlotStartUTC));
    if (index >= 0 && compactChrome) {
      setCurrentDayIndex(index);
    }
    setActiveHighlightedSlotStartUTC(highlightedSlotStartUTC);
    const timer = window.setTimeout(() => setActiveHighlightedSlotStartUTC((current) => current === highlightedSlotStartUTC ? null : current), 1800);
    const raf = window.requestAnimationFrame(() => {
      const escaped = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(highlightedSlotStartUTC)
        : highlightedSlotStartUTC.replace(/"/g, '\\"');
      const cell = gridRef.current?.querySelector<HTMLElement>(`[data-slot-start-utc="${escaped}"]`) || document.querySelector<HTMLElement>(`[data-slot-start-utc="${escaped}"]`);
      cell?.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
      cell?.focus?.();
    });
    return () => {
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
    };
  }, [highlightedSlotStartUTC, highlightedSlotNonce, compactChrome, grid.days, grid.rowTimes, matrix]);

  const focusCell = useCallback((rowIdx: number, colIdx: number) => {
    focusCellRef.current = [rowIdx, colIdx];
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-row="${rowIdx}"][data-col="${colIdx}"]`);
    el?.focus();
  }, []);

  // What is still missing (name, passcode, ...) is shown once someone actually taps, not up
  // front: the join panel already asks for it, and a warning before any action reads as an error.
  const [blockedTapSeen, setBlockedTapSeen] = useState(false);
  const notifyBlockedInteraction = useCallback(() => {
    setBlockedTapSeen(true);
    onBlockedInteraction?.();
  }, [onBlockedInteraction]);

  const renderVoteBrushControls = (compact: boolean) => (
    <div
      data-testid={compact ? 'compact-vote-brush-controls' : 'vote-brush-controls'}
      className={`surface-muted rounded-lg p-2 ${
        !compact && stickyVoteBrush ? 'sticky top-2 z-20 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-canvas/80' : ''
      }`}
    >
      <div className={`flex ${compact ? 'flex-col gap-2' : 'flex-col'}`}>
        <div>
          <p className="text-2xs font-semibold text-ink">{pick('Paint vote type', 'Оберіть тип голосу')}</p>
          {compact ? null : null}
        </div>
        <div className={`button-secondary-ui inline-flex ${compact ? 'w-full' : 'w-full max-w-xs'} rounded-lg p-1`}>
          <button
            type="button"
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              voteBrush === 'available' ? 'bg-emerald-700 text-white' : 'text-ink'
            }`}
            onClick={() => {
              if (interactionLocked) {
                notifyBlockedInteraction();
                return;
              }
              setVoteBrush('available');
            }}
            aria-disabled={interactionLocked}
          >
            {pick('Can make', 'Можу')}
          </button>
          {allowIfNeeded && (
            <button
              type="button"
              className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
                voteBrush === 'if_needed' ? 'bg-amber-500 text-white' : 'text-ink'
              }`}
              onClick={() => {
                if (interactionLocked) {
                  notifyBlockedInteraction();
                  return;
                }
                setVoteBrush('if_needed');
              }}
              aria-disabled={interactionLocked}
            >
              {pick('If needed', 'Якщо потрібно')}
            </button>
          )}
          <button
            type="button"
            className={`flex-1 rounded-md px-3 py-1.5 text-xs font-semibold ${
              voteBrush === 'cannot_make' ? 'bg-rose-600 text-white' : 'text-ink'
            }`}
            onClick={() => {
              if (interactionLocked) {
                notifyBlockedInteraction();
                return;
              }
              setVoteBrush('cannot_make');
            }}
            aria-disabled={interactionLocked}
          >
            {pick("Can't make", 'Не можу')}
          </button>
        </div>
      </div>
    </div>
  );

  const handleGridKeyDown = useCallback((e: React.KeyboardEvent) => {
    if (interactionLocked) {
      if (e.key === 'Enter' || e.key === ' ' || e.key.startsWith('Arrow')) {
        e.preventDefault();
        notifyBlockedInteraction();
      }
      return;
    }
    const [row, col] = focusCellRef.current;
    let nextRow = row;
    let nextCol = col;
    switch (e.key) {
      case 'ArrowRight': nextCol = Math.min(col + 1, colCount - 1); break;
      case 'ArrowLeft': nextCol = Math.max(col - 1, 0); break;
      case 'ArrowDown': nextRow = Math.min(row + 1, rowCount - 1); break;
      case 'ArrowUp': nextRow = Math.max(row - 1, 0); break;
      case 'Home': nextCol = 0; break;
      case 'End': nextCol = colCount - 1; break;
      case 'Escape': (e.target as HTMLElement).blur(); return;
      case 'Enter':
      case ' ': {
        e.preventDefault();
        const day = grid.days[col];
        const rowTime = grid.rowTimes[row];
        if (day && rowTime) {
          const slotStartUTC = matrix[`${day.key}|${rowTime.key}`];
          if (slotStartUTC && !isEventLocked && !isReadOnly) {
            const current = getSelectedState(slotStartUTC);
            const nextState = getNextCycleState(current);
            onSetSlot(slotStartUTC, nextState);
          }
        }
        return;
      }
      default: return;
    }
    if (nextRow !== row || nextCol !== col) {
      e.preventDefault();
      focusCell(nextRow, nextCol);
    }
  }, [interactionLocked, notifyBlockedInteraction, colCount, rowCount, grid.days, grid.rowTimes, matrix, isEventLocked, isReadOnly, getSelectedState, getNextCycleState, onSetSlot, focusCell]);

  const formatTimeRange = useCallback((slotStartUTC: string): string => {
    const start = new Date(slotStartUTC);
    const end = new Date(start.getTime() + slotLengthMinutes * 60_000);
    const startLabel = formatInTimeZone(start, participantTimezone, 'HH:mm');
    const endLabel = formatInTimeZone(end, participantTimezone, 'HH:mm');
    return `${startLabel}-${endLabel}`;
  }, [slotLengthMinutes, participantTimezone]);

  const getSlotCounts = useCallback((slotStartUTC: string): SlotCounts => {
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
  }, [heatmapBySlot, participantCount]);

  // Screen readers get what sighted people read from colour and the "P" badge.
  const describeSlot = (selectedState: SlotVoteState, counts: { available: number; ifNeeded: number }) => {
    const mine = selectedState === 'available'
      ? pick('Can make', 'Можу')
      : selectedState === 'if_needed'
        ? pick('If needed', 'Якщо потрібно')
        : selectedState === 'cannot_make'
          ? pick("Can't make", 'Не можу')
          : '';
    const others = `${counts.available}/${participantCount} ${pick('can make', 'можуть')}`
      + (allowIfNeeded && counts.ifNeeded > 0 ? `, ${counts.ifNeeded} ${pick('if needed', 'якщо потрібно')}` : '');
    return mine ? `${mine}; ${others}` : others;
  };

  const applySlot = useCallback((slotStartUTC: string, nextState: SlotVoteState) => {
    if (interactionLocked) {
      notifyBlockedInteraction();
      return;
    }
    if (isEventLocked || isReadOnly) {
      return;
    }
    const currentState = getSelectedState(slotStartUTC);
    if (currentState !== nextState) {
      onSetSlot(slotStartUTC, nextState);
    }
  }, [interactionLocked, notifyBlockedInteraction, isEventLocked, isReadOnly, getSelectedState, onSetSlot]);

  const slotBackground = useCallback((score: number): string => {
    if (maxScore <= minScore) {
      return '#f6f7f3';
    }
    const normalized = (score - minScore) / (maxScore - minScore);
    const lightness = 92 - normalized * 62;
    return `hsl(172 78% ${lightness.toFixed(1)}%)`;
  }, [minScore, maxScore]);

  const slotBackgroundLightness = useCallback((score: number): number => {
    if (maxScore <= minScore) {
      return 92;
    }
    const normalized = (score - minScore) / (maxScore - minScore);
    return 92 - normalized * 62;
  }, [minScore, maxScore]);

  const legendColorForCount = useCallback((count: number): string => {
    return slotBackground(slotScore(count, 0, 0, participantCount));
  }, [slotBackground, participantCount]);

  const dayBestScores = useMemo(
    () =>
      grid.days.map((day) => {
        let best: number | undefined;
        for (const row of grid.rowTimes) {
          const slotStart = matrix[`${day.key}|${row.key}`];
          if (!slotStart) continue;
          const { score } = getSlotCounts(slotStart);
          if (best === undefined || score > best) best = score;
        }
        return best;
      }),
    [grid.days, grid.rowTimes, matrix, getSlotCounts]
  );

  const countTextClass = useCallback((score: number): string => {
    return slotBackgroundLightness(score) <= DARK_TEXT_LIGHTNESS_THRESHOLD ? 'text-white drop-shadow-sm' : 'text-teal-950';
  }, [slotBackgroundLightness]);

  const formatDualTz = useCallback((slotStartUTC: string): string | null => {
    if (eventTimezoneMatchesParticipant) return null;
    const start = new Date(slotStartUTC);
    const eventStart = formatInTimeZone(start, event.event_timezone, 'HH:mm');
    const eventEnd = formatInTimeZone(
      new Date(start.getTime() + slotLengthMinutes * 60_000),
      event.event_timezone,
      'HH:mm'
    );
    return `${eventStart}-${eventEnd}`;
  }, [eventTimezoneMatchesParticipant, event.event_timezone, slotLengthMinutes]);

  const activateCompactSlot = useCallback((slotStartUTC: string, selectedState: SlotVoteState) => {
    if (interactionLocked) {
      notifyBlockedInteraction();
      return;
    }
    if (isEventLocked || isReadOnly) {
      return;
    }
    const nextState = getNextCycleState(selectedState);
    lastPaintRef.current = [{ slotStart: slotStartUTC, previousState: selectedState }];
    onSetSlot(slotStartUTC, nextState);
  }, [interactionLocked, notifyBlockedInteraction, getNextCycleState, isEventLocked, isReadOnly, onSetSlot]);

  return (
    <div
      data-testid="availability-grid-surface"
      className={`surface-card defer-render overflow-hidden rounded-2xl p-3 ${interactionLocked ? 'opacity-85' : ''}`}
      style={{ overflowAnchor: 'none' }}
      aria-disabled={interactionLocked}
      onPointerDownCapture={() => {
        if (interactionLocked) {
          notifyBlockedInteraction();
        }
      }}
      onPointerUp={() => {
        if (currentPaintRef.current.length > 0) {
          lastPaintRef.current = currentPaintRef.current;
          currentPaintRef.current = [];
        }
        setDragging(false);
      }}
      onPointerCancel={() => {
        if (currentPaintRef.current.length > 0) {
          lastPaintRef.current = currentPaintRef.current;
          currentPaintRef.current = [];
        }
        setDragging(false);
      }}
    >
      {/* Onboarding hint — shown once per user */}
      {showOnboarding && !isReadOnly && !isEventLocked && (
        <div className="mb-3 flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 p-3">
          <span className="mt-0.5 text-base">💡</span>
          <div className="flex-1 text-xs text-sky-900">
            {compactChrome
              ? pick(
                  'Tap any time slot to cycle through: ✓ Can make → ~ If needed → × Can\'t make → clear. Use the arrows to switch days.',
                  'Натисніть на слот, щоб обрати: ✓ Можу → ~ Якщо потрібно → × Не можу → очистити. Використовуйте стрілки для зміни дня.'
                )
              : pick(
                  'Choose a vote type above (Can make / If needed / Can\'t make), then click and drag across slots to paint your availability.',
                  'Оберіть тип голосу вище (Можу / Якщо потрібно / Не можу), потім клікніть і перетягніть по слотах.'
                )}
          </div>
          <button
            type="button"
            onClick={() => { setShowOnboarding(false); markOnboardingSeen(); }}
            className="shrink-0 rounded-md px-2 py-1 text-2xs font-semibold text-sky-700 hover:bg-sky-100"
          >
            {pick('Got it', 'Зрозуміло')}
          </button>
        </div>
      )}
      {showContextMeta &&
        (compactChrome ? (
          <div className="mb-3 flex flex-wrap gap-2 text-2xs text-ink">
            <span className="surface-muted inline-flex items-center rounded-full px-2 py-1">
              {pick('Times shown in', 'Час показано в')}: {participantTimezone}
            </span>
            {!eventTimezoneMatchesParticipant && (
              <span className="surface-warning inline-flex items-center rounded-full px-2 py-1">
                {pick('Event timezone', 'Часовий пояс події')}: {event.event_timezone}
              </span>
            )}
          </div>
        ) : (
          <div className="text-muted-ui mb-3 grid gap-1 text-xs sm:grid-cols-3 sm:gap-3">
            <p>{pick('Event timezone', 'Часовий пояс події')}: {event.event_timezone}</p>
            <p>{pick('Your timezone', 'Ваш часовий пояс')}: {participantTimezone}</p>
            <p>{pick('Event length', 'Тривалість події')}: {eventLengthDisplay}</p>
            {!eventTimezoneMatchesParticipant && (
              <p className="surface-warning col-span-full rounded-md px-2 py-1">
                {pick('Times below are in YOUR timezone. Event organizer\'s timezone differs.', 'Часи нижче у ВАШОМУ часовому поясі. Часовий пояс організатора відрізняється.')}
              </p>
            )}
          </div>
        ))}
      {!compactChrome && (
        <div className="mb-3 flex flex-wrap gap-2 text-2xs">
          {!isReadOnly && (
            <>
              <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
                <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-teal-500" />
                {pick('You selected', 'Ви обрали')}
              </span>
              {allowIfNeeded && (
                <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
                  <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-amber-400" />
                  {pick('If needed', 'Якщо потрібно')}
                </span>
              )}
              <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
                <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-rose-400" />
                {pick("You can't make", 'Ви не можете')}
              </span>
            </>
          )}
          {showLockedLegend && (
            <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
              <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-amber-300" />
              {pick('Locked final time', 'Зафіксований фінальний час')}
            </span>
          )}
          <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
            <span className="legend-dot h-2.5 w-2.5 rounded-sm bg-emerald-300" />
            {pick('Darker means more people available', 'Темніше = більше людей можуть')}
          </span>
          <span className="legend-chip surface-muted inline-flex items-center gap-1 rounded-full px-2 py-1 text-ink">
            <span className="button-secondary-ui text-muted-ui inline-flex h-4 w-4 items-center justify-center rounded-full text-micro">
              P
            </span>
            {pick('P = number of people who can make it', 'P = кількість людей, які можуть')}
          </span>
        </div>
      )}
      {interactionLockedMessage && blockedTapSeen ? (
        <div className="mb-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          {interactionLockedMessage}
        </div>
      ) : null}
      {!isReadOnly && !isEventLocked && !compactChrome && <div className="mb-3">{renderVoteBrushControls(false)}</div>}
      {!compactChrome && (
        <div className="surface-muted mb-3 rounded-lg px-2 py-2">
          <p className="text-muted-ui mb-1 text-2xs font-semibold">{pick('Response heatmap', 'Теплокарта відповідей')}</p>
          {focusMode === 'best' && maxScore > 0 && (
            <p className="text-subtle-ui mb-2 text-2xs">
              {pick('Best-only mode highlights slots with stronger consensus.', 'Режим "лише найкращі" підсвічує слоти з кращим консенсусом.')}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {legendCounts.map((count) => (
              <span key={count} className="button-secondary-ui text-muted-ui inline-flex items-center gap-1 rounded-full px-2 py-1 text-2xs">
                <span className="h-3 w-3 rounded-sm border border-emerald-200" style={{ backgroundColor: legendColorForCount(count) }} />
                <span className="inline-flex items-center gap-1">
                  <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-slate-300 text-micro text-muted-ui">P</span>
                  {count}/{participantCount || 0}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      {compactChrome ? (
        /* ── Mobile: day-by-day card view with tap-to-cycle only ── */
        <div className="max-w-full overflow-x-hidden">
          {/* Same text as the first-visit tip above; show it once that tip is dismissed. */}
          {!isReadOnly && !isEventLocked && !showOnboarding && (
            <div className="mb-3 rounded-lg border border-emerald-100 bg-canvas/50 p-2">
              <p className="text-2xs text-muted-ui">
                {allowIfNeeded
                  ? pick(
                      'Tap the same slot again to cycle: ✓ Can make → ~ If needed → × Can\'t make → clear',
                      'Натисніть на той самий слот ще раз, щоб циклічно перемикати: ✓ Можу → ~ Якщо потрібно → × Не можу → очистити'
                    )
                  : pick(
                      'Tap the same slot again to cycle: ✓ Can make → × Can\'t make → clear',
                      'Натисніть на той самий слот ще раз, щоб циклічно перемикати: ✓ Можу → × Не можу → очистити'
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
              {grid.days.map((day, i) => {
                // Shade each day by its best slot so the strongest day stands out without paging.
                const dayScore = dayBestScores[i];
                const shaded = maxScore > minScore && dayScore !== undefined;
                return (
                  <button
                    key={day.key}
                    type="button"
                    data-testid="day-dot"
                    onClick={() => setCurrentDayIndex(i)}
                    className={`h-3 w-3 rounded-full transition-colors ${
                      i === currentDayIndex ? 'ring-2 ring-accent ring-offset-1' : ''
                    } ${shaded ? 'border border-emerald-300' : i === currentDayIndex ? 'bg-accent' : 'bg-emerald-200'}`}
                    style={shaded ? { backgroundColor: slotBackground(dayScore) } : undefined}
                    aria-label={day.label}
                    aria-current={i === currentDayIndex ? 'date' : undefined}
                  />
                );
              })}
            </div>
          )}
          {/* Bulk select / clear buttons */}
          {!isReadOnly && !isEventLocked && (
            <div className="mb-2 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  if (interactionLocked) {
                    notifyBlockedInteraction();
                    return;
                  }
                  const day = grid.days[currentDayIndex];
                  if (!day) return;
                  const updates: Array<{ slotStartUTC: string; nextState: SlotVoteState }> = [];
                  for (const row of grid.rowTimes) {
                    const slotStart = matrix[`${day.key}|${row.key}`];
                    if (slotStart && getSelectedState(slotStart) !== 'available') {
                      updates.push({ slotStartUTC: slotStart, nextState: 'available' });
                    }
                  }
                  if (updates.length > 0) {
                    if (onSetManySlots) {
                      onSetManySlots(updates);
                    } else {
                      updates.forEach(({ slotStartUTC, nextState }) => onSetSlot(slotStartUTC, nextState));
                    }
                  }
                }}
                className="flex-1 rounded-lg border border-emerald-300 bg-emerald-50 py-1.5 text-xs font-semibold text-emerald-800"
              >
                ✓ {pick('Can make all day', 'Можу весь день')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (interactionLocked) {
                    notifyBlockedInteraction();
                    return;
                  }
                  const day = grid.days[currentDayIndex];
                  if (!day) return;
                  const updates: Array<{ slotStartUTC: string; nextState: SlotVoteState }> = [];
                  for (const row of grid.rowTimes) {
                    const slotStart = matrix[`${day.key}|${row.key}`];
                    if (slotStart && getSelectedState(slotStart) !== 'none') {
                      updates.push({ slotStartUTC: slotStart, nextState: 'none' });
                    }
                  }
                  if (updates.length > 0) {
                    if (onSetManySlots) {
                      onSetManySlots(updates);
                    } else {
                      updates.forEach(({ slotStartUTC, nextState }) => onSetSlot(slotStartUTC, nextState));
                    }
                  }
                }}
                className="button-secondary-ui flex-1 rounded-lg py-1.5 text-xs font-semibold"
              >
                {pick('Clear this day', 'Очистити цей день')}
              </button>
            </div>
          )}
          {/* Slot list for current day */}
          <div
            className="space-y-1.5 overflow-x-hidden"
            style={{ touchAction: 'pan-y' }}
          >
            {grid.rowTimes.map((row) => {
              const day = grid.days[currentDayIndex];
              if (!day) return null;
              const slotStartUTC = matrix[`${day.key}|${row.key}`];
              if (!slotStartUTC) return null;

              const counts = getSlotCounts(slotStartUTC);
              const selectedState = getSelectedState(slotStartUTC);
              const locked = lockedSlotSet.has(slotStartUTC);
              const localLabel = formatTimeRange(slotStartUTC);
              const isBestFocused = counts.score >= bestThreshold;
              const isDimmed = focusMode === 'best' && !locked && selectedState === 'none' && !isBestFocused;
              const availableReadableClass = countTextClass(counts.score);
              const isHighlighted = activeHighlightedSlotStartUTC === slotStartUTC;

              let cellClass =
                'flex w-full touch-manipulation items-center justify-between rounded-xl px-4 py-3 text-left transition-colors';
              let cellStyle: React.CSSProperties = {};
              let stateIcon: React.ReactNode = null;

              if (locked) {
                cellClass += ' border-2 border-amber-400 bg-amber-200';
              } else if (selectedState === 'available') {
                cellClass += ' border-2 border-teal-700';
                cellStyle = { backgroundColor: slotBackground(counts.score) };
                stateIcon = <span className={`text-xs font-bold ${availableReadableClass}`}>✓ {pick('Can make', 'Можу')}</span>;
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
              if (isHighlighted) cellClass += ' ring-2 ring-offset-2 ring-accent animate-highlight-date';

                const labelClass = locked
                  ? 'text-amber-900'
                  : selectedState === 'available'
                    ? availableReadableClass
                    : selectedState === 'if_needed'
                      ? 'text-amber-900'
                      : selectedState === 'cannot_make'
                        ? 'text-rose-700'
                        : countTextClass(counts.score);

                const metaClass = locked
                  ? 'text-amber-800'
                  : selectedState === 'available'
                    ? availableReadableClass
                    : selectedState === 'if_needed'
                      ? 'text-amber-700'
                      : selectedState === 'cannot_make'
                        ? 'text-rose-600'
                        : // Grey on a mid or dark heat colour was unreadable; follow the count's contrast instead.
                          `${availableReadableClass} opacity-80`;

                const countClass = locked
                  ? 'text-amber-900'
                  : selectedState === 'available'
                    ? availableReadableClass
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
                  data-slot-start-utc={slotStartUTC}
                  aria-label={`${grid.days[currentDayIndex]?.label ?? ''} ${localLabel}, ${describeSlot(selectedState, counts)}`}
                  aria-pressed={selectedState !== 'none'}
                  aria-disabled={interactionLocked || isEventLocked || isReadOnly}
                  // Click only: a finger that scrolls the list never produces a click.
                  onClick={(event) => {
                    if (interactionLocked) {
                      event.preventDefault();
                      event.stopPropagation();
                      notifyBlockedInteraction();
                      return;
                    }
                    activateCompactSlot(slotStartUTC, selectedState);
                  }}
                >
                  <span className="flex flex-col">
                    <span className={`text-sm font-medium ${labelClass}`}>{localLabel}</span>
                    {(() => { const dtz = formatDualTz(slotStartUTC); return dtz ? <span className={`text-3xs ${metaClass}`}>{pick('Event tz', 'Час події')}: {dtz}</span> : null; })()}
                  </span>
                  <span className="flex items-center gap-2">
                    {stateIcon}
                    {/* A zero on every empty slot is noise; the colour already says nobody picked it. */}
                    {counts.available > 0 && (
                      <span className={`inline-flex items-center gap-0.5 text-xs font-semibold ${countClass}`} title={pick('People who can make it', 'Людей, які можуть')}>
                        <span className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-current text-micro font-semibold leading-none">
                          P
                        </span>
                        {counts.available}
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        /* ── Desktop: standard CSS Grid with brush + drag ── */
        // Long polls (up to 60 days) scroll sideways instead of squeezing columns to a sliver.
        <div className="overflow-x-auto pb-1">
        <div
          ref={gridRef}
          role="grid"
          aria-label={pick('Availability grid', 'Таблиця доступності')}
          className="grid gap-1"
          style={{
            gridTemplateColumns: `64px repeat(${colCount}, minmax(${MIN_DESKTOP_COLUMN_PX}px, 1fr))`,
            // As wide as the columns need, so the sticky time column stays inside its box while scrolling.
            minWidth: 64 + colCount * (MIN_DESKTOP_COLUMN_PX + 4)
          }}
          onKeyDown={handleGridKeyDown}
        >
          <div role="presentation" />
          {grid.days.map((day) => (
            <div key={day.key} role="columnheader" className="rounded-md bg-soft px-1 py-1 text-center text-3xs font-semibold text-ink sm:text-xs">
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
                <div role="rowheader" className="sticky left-0 z-10 flex items-center justify-end bg-white pr-1 text-3xs font-medium text-muted-ui sm:text-xs">{localLabel}</div>
                {grid.days.map((day, colIndex) => {
                  const slotStartUTC = matrix[`${day.key}|${row.key}`];
                  if (!slotStartUTC) {
                    return <div key={`${day.key}-${row.key}`} className="h-10 rounded-md border border-transparent bg-transparent" />;
                  }

                const counts = getSlotCounts(slotStartUTC);
                const selectedState = getSelectedState(slotStartUTC);
                const locked = lockedSlotSet.has(slotStartUTC);
                const isBestFocused = counts.score >= bestThreshold;
                const isDimmed = focusMode === 'best' && !locked && selectedState === 'none' && !isBestFocused;
                const isHighlighted = activeHighlightedSlotStartUTC === slotStartUTC;

                let className = compactChrome
                  ? 'relative flex h-20 min-h-[72px] max-h-[72px] flex-col items-end justify-between rounded-md border pb-1 pr-1 transition touch-manipulation'
                  : 'relative flex h-[70px] min-h-[70px] max-h-[70px] flex-col items-end justify-between rounded-md border pb-0.5 pr-1 transition touch-manipulation focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';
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
                if (isHighlighted) {
                  className += ' ring-2 ring-offset-2 ring-accent animate-highlight-date';
                }
                const availableReadableClass = countTextClass(counts.score);
                const countClass = locked
                  ? 'text-amber-900'
                  : selectedState === 'available'
                    ? availableReadableClass
                    : selectedState === 'if_needed'
                      ? 'text-amber-900'
                    : selectedState === 'cannot_make'
                      ? 'text-rose-700'
                      : countTextClass(counts.score);
                const dualTzLabel = formatDualTz(slotStartUTC);
                const titleText = (allowIfNeeded
                  ? `${counts.available} ${pick('can make', 'можуть')}, ${counts.ifNeeded} ${pick('if needed', 'якщо потрібно')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}, ${participantCount} ${pick('participants', 'учасників')}`
                  : `${counts.available} ${pick('can make', 'можуть')}, ${counts.cannotMake} ${pick("can't make", 'не можуть')}, ${participantCount} ${pick('participants', 'учасників')}`)
                  + (dualTzLabel ? `\n${pick('Event tz', 'Час події')}: ${dualTzLabel}` : '');

                return (
                  <button
                    key={`${day.key}-${row.key}`}
                    type="button"
                    data-row={rowIndex}
                    data-col={colIndex}
                    data-slot-start-utc={slotStartUTC}
                    aria-label={`${day.label} ${localLabel}, ${describeSlot(selectedState, counts)}`}
                    aria-pressed={selectedState !== 'none'}
                    className={className}
                    aria-disabled={interactionLocked || isEventLocked || isReadOnly}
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
                    tabIndex={rowIndex === 0 && colIndex === 0 ? 0 : -1}
                    onFocus={() => { focusCellRef.current = [rowIndex, colIndex]; }}
                    onPointerDown={(eventPointer) => {
                      lastPointerTypeRef.current = eventPointer.pointerType;
                      if (interactionLocked) {
                        notifyBlockedInteraction();
                        return;
                      }
                      if (isEventLocked || isReadOnly) {
                        return;
                      }
                      if (eventPointer.pointerType === 'touch') {
                        // Leave the gesture to the browser so a swipe scrolls the page; a tap
                        // votes in onClick. (Touch pointers are captured by the first cell, so
                        // drag-painting never worked on touch anyway.)
                        return;
                      }
                      eventPointer.preventDefault();
                      const current = getSelectedState(slotStartUTC);
                      const nextState: SlotVoteState = current === voteBrush ? 'none' : voteBrush;
                      setDragTarget(nextState);
                      setDragging(true);
                      currentPaintRef.current = [{ slotStart: slotStartUTC, previousState: current }];
                      applySlot(slotStartUTC, nextState);
                    }}
                    onPointerEnter={() => {
                      if (interactionLocked) {
                        return;
                      }
                      if (dragging) {
                        const prev = getSelectedState(slotStartUTC);
                        currentPaintRef.current.push({ slotStart: slotStartUTC, previousState: prev });
                        applySlot(slotStartUTC, dragTarget);
                      }
                    }}
                    onPointerUp={() => {
                      if (currentPaintRef.current.length > 0) {
                        lastPaintRef.current = currentPaintRef.current;
                        currentPaintRef.current = [];
                      }
                      setDragging(false);
                    }}
                    onClick={(eventClick) => {
                      if (lastPointerTypeRef.current === 'touch') {
                        lastPointerTypeRef.current = 'mouse';
                        if (!interactionLocked) {
                          const current = getSelectedState(slotStartUTC);
                          const nextState: SlotVoteState = current === voteBrush ? 'none' : voteBrush;
                          lastPaintRef.current = [{ slotStart: slotStartUTC, previousState: current }];
                          applySlot(slotStartUTC, nextState);
                        }
                      }
                      if (!(eventClick.target as HTMLElement).matches(':focus-visible')) eventClick.currentTarget.blur();
                    }}
                  >
                    <span style={{ minHeight: 16, display: 'block', height: 16, lineHeight: '16px', width: '100%' }}>
                      {selectedState === 'available' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-3xs font-bold text-teal-900">✓</span>
                      ) : selectedState === 'if_needed' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-3xs font-bold text-amber-700">~</span>
                      ) : selectedState === 'cannot_make' && !locked ? (
                        <span className="pointer-events-none absolute left-1 top-0.5 text-3xs font-bold text-rose-700">×</span>
                      ) : null}
                    </span>
                    <span className={`pointer-events-none block text-3xs font-semibold ${countClass}`} style={{ minHeight: 16, lineHeight: '16px' }}>
                      {isDimmed ? (
                        '·'
                      ) : counts.available === 0 ? null : (
                        <span className="inline-flex items-center gap-1">
                          <span className="inline-flex h-3 w-3 items-center justify-center rounded-full border border-current text-micro font-semibold leading-none">
                            P
                          </span>
                          {counts.available}
                        </span>
                      )}
                    </span>
                    {dualTzLabel && !isDimmed && (
                      <span className="pointer-events-none block text-micro leading-tight text-subtle-ui">{dualTzLabel}</span>
                    )}
                  </button>
                );
              })}
            </Fragment>
          );
        })}
        </div>
        </div>
      )}
    </div>
  );
});
