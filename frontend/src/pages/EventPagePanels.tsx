import type { Dispatch, SetStateAction } from 'react';
import { Link } from 'react-router-dom';
import { trackEvent } from '../lib/analytics';
import { icsUrl } from '../api/client';
import type { Locale } from '../lib/i18n';
import type { EventView, HeatmapSlot } from '../types/api';
import type { LiveSyncTransport } from './eventPageUtils';
import { formatSlotChoice } from './eventPageUtils';

// ---------------------------------------------------------------------------
// FinalAnswerSummaryCard
// ---------------------------------------------------------------------------

interface FinalAnswerSummaryCardProps {
  slug: string;
  pick: (en: string, uk: string) => string;
  lockedSlotStartUTCList: string[];
  finalSlotLabels: string[];
  participantTimezone: string;
  isOrganizerView: boolean;
  googleAddCalendarURL: string | null;
  outlookAddCalendarURL: string | null;
}

export function FinalAnswerSummaryCard({
  slug,
  pick,
  lockedSlotStartUTCList,
  finalSlotLabels,
  participantTimezone,
  isOrganizerView,
  googleAddCalendarURL,
  outlookAddCalendarURL,
}: FinalAnswerSummaryCardProps) {
  return (
    <div data-testid="final-answer-card" className="surface-card rounded-3xl px-5 py-5 text-sm text-ink">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-emerald-700">
        {pick('Final answer', 'Остаточна відповідь')}
      </p>
      {lockedSlotStartUTCList.length > 0 ? (
        <div className="mt-3 space-y-3">
          <p className="max-w-[22ch] text-[28px] font-semibold leading-[1.05] tracking-[-0.03em] text-ink">{finalSlotLabels[0]}</p>
          {finalSlotLabels.length > 1 && (
            <div className="surface-muted space-y-1 rounded-2xl p-3">
              <p className="text-muted-ui text-2xs font-semibold uppercase tracking-wide">
                {pick('Also locked', 'Також зафіксовано')}
              </p>
              {finalSlotLabels.slice(1).map((label) => (
                <p key={label} className="text-sm text-ink">
                  {label}
                </p>
              ))}
            </div>
          )}
          <div className="surface-muted rounded-2xl p-3 text-xs text-ink">
            <p>{pick('Shown in your selected timezone.', 'Показано у вибраному часовому поясі.')} {participantTimezone}</p>
            <p className="mt-1">{pick('Voting is closed. This is the single answer to send back to the group.', 'Голосування завершено. Це єдина відповідь, яку потрібно надіслати групі.')}</p>
          </div>
        </div>
      ) : (
        <div className="surface-muted mt-3 rounded-2xl p-3 text-ink">
          <p className="font-semibold">{pick('Event finalized', 'Подію завершено')}</p>
          <p className="mt-1">{pick('No final slot was selected.', 'Фінальний слот не був обраний.')}</p>
        </div>
      )}
      {lockedSlotStartUTCList.length > 0 && !isOrganizerView && (
        <>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <a
              href={icsUrl(slug)}
              onClick={() => {
                trackEvent('ics_downloaded', { event_slug: slug });
                trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'ics', surface: 'participant_locked_card' });
              }}
              className="button-secondary-ui touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold"
            >
              {pick('Download ICS', 'Завантажити ICS')}
            </a>
            {googleAddCalendarURL && (
              <a
                href={googleAddCalendarURL}
                target="_blank"
                rel="noreferrer"
                onClick={() => trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'google', surface: 'participant_locked_card' })}
                className="button-secondary-ui touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold"
              >
                {pick('Add to Google', 'Додати в Google')}
              </a>
            )}
            {outlookAddCalendarURL && (
              <a
                href={outlookAddCalendarURL}
                target="_blank"
                rel="noreferrer"
                onClick={() => trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'outlook', surface: 'participant_locked_card' })}
                className="button-secondary-ui touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold"
              >
                {pick('Add to Outlook', 'Додати в Outlook')}
              </a>
            )}
          </div>
          <p className="text-muted-ui mt-2 text-xs">
            {pick(
              'Download ICS or add this finalized time directly to Google Calendar / Outlook.',
              'Завантажте ICS або додайте цей фінальний час прямо в Google Calendar / Outlook.'
            )}
          </p>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// EventPageHeader
// ---------------------------------------------------------------------------

interface EventPageHeaderProps {
  pick: (en: string, uk: string) => string;
  eventTitle: string;
  eventTimezone: string;
  isParticipantView: boolean;
  isOrganizerView: boolean;
  votingOpen: boolean;
  liveTransport: LiveSyncTransport;
  manualRefreshing: boolean;
  refreshManually: () => Promise<void>;
  isParticipantDesktopLayout: boolean;
  isOrganizerDesktopLayout: boolean;
  showEventLengthInHeader: boolean;
  eventLengthText: string;
  error: string | null;
}

export function EventPageHeader({
  pick,
  eventTitle,
  eventTimezone,
  isParticipantView,
  isOrganizerView,
  votingOpen,
  liveTransport,
  manualRefreshing,
  refreshManually,
  isParticipantDesktopLayout,
  isOrganizerDesktopLayout,
  showEventLengthInHeader,
  eventLengthText,
  error,
}: EventPageHeaderProps) {
  return (
    <header
      className={`surface-card rounded-2xl ${isParticipantView ? 'p-3' : 'p-3 sm:p-4'}`}
    >
      <div className="text-muted-ui flex flex-wrap items-center justify-between gap-2 text-2xs font-semibold uppercase tracking-[0.1em]">
        <Link to="/" className="no-underline text-inherit">
          whenwemeet.io
        </Link>
        <Link to="/why-whenwemeet" className="text-ink underline">
          Why WhenWeMeet
        </Link>
      </div>
      <div className="flex flex-wrap items-start justify-between gap-2 sm:items-center">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${
              votingOpen
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-300 bg-amber-50 text-amber-900'
            }`}
          >
            {votingOpen ? pick('Voting open', 'Голосування відкрите') : pick('Time selected', 'Час обрано')}
          </span>
          <p className="text-muted-ui truncate text-xs font-medium">
            {votingOpen
              ? liveTransport === 'sse'
                ? pick('Live updates instantly.', 'Оновлення наживо миттєво.')
                : liveTransport === 'long_poll'
                  ? pick('Live updates as changes happen.', 'Оновлення наживо при змінах.')
                  : liveTransport === 'manual'
                    ? pick('Live updates paused to protect availability. Refresh for latest.', 'Оновлення призупинено для стабільності. Оновіть сторінку вручну.')
                    : pick('Live updates in retry mode.', 'Оновлення в режимі повторних спроб.')
              : pick('Final slot locked.', 'Фінальний слот зафіксовано.')}
          </p>
        </div>
        {votingOpen && liveTransport === 'manual' && (
          <button
            type="button"
            onClick={() => { refreshManually().catch(() => undefined); }}
            disabled={manualRefreshing}
            className="inline-flex h-8 items-center rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-semibold text-amber-900 disabled:opacity-70"
          >
            {manualRefreshing ? pick('Refreshing...', 'Оновлюємо...') : pick('Refresh now', 'Оновити')}
          </button>
        )}
      </div>
      <div className="mt-1">
        <div className={isParticipantDesktopLayout || isOrganizerDesktopLayout ? 'flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between' : ''}>
          <div className="min-w-0 flex-1">
            <h1
              className={`font-display leading-[1.08] tracking-[-0.02em] break-words text-ink ${isParticipantView ? 'text-[27px] sm:text-[32px]' : 'text-[32px] sm:text-[40px]'}`}
            >
              {eventTitle}
            </h1>
            <div className="mt-1 flex flex-wrap gap-2 text-2xs font-medium text-slate-700">
              {isOrganizerView && !isOrganizerDesktopLayout && (
                <span className="surface-muted rounded-full px-2.5 py-1">
                  {pick('Event timezone', 'Часовий пояс події')}: {eventTimezone}
                </span>
              )}
              {showEventLengthInHeader && (
                <span className="surface-muted rounded-full px-2.5 py-1">
                  {pick('Event length', 'Тривалість події')}: {eventLengthText}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      {error && <p className="surface-danger relative mt-3 rounded-lg px-3 py-2 text-sm">{error}</p>}
    </header>
  );
}

// ---------------------------------------------------------------------------
// OrganizerStatusPanel
// ---------------------------------------------------------------------------

interface OrganizerStatusPanelProps {
  slug: string;
  pick: (en: string, uk: string) => string;
  locale: Locale;
  event: EventView['event'];
  slotChoices: EventView['event_slots'];
  participantTimezone: string;
  participantCount: number;
  isDesktopLayout: boolean;
  countMap: Map<string, HeatmapSlot>;
  lockedSlotStartUTCList: string[];
  panelState: 'collecting' | 'ready_to_finalize' | 'finalized';
  primaryCalendarHref: string | null;
  googleAddCalendarURL: string | null;
  outlookAddCalendarURL: string | null;
  organizerEmailHref: string;
  duplicatePollEnabled: boolean;
  lockSlots: string[];
  setLockSlots: Dispatch<SetStateAction<string[]>>;
  locking: boolean;
  showFinalizeMode: boolean;
  setShowFinalizeMode: Dispatch<SetStateAction<boolean>>;
  finalizeError: string | null;
  onLock: () => Promise<void>;
  shareStatus: string;
  onCopyLink: () => Promise<void>;
  onNativeShare: () => Promise<void>;
  onOpenQR: () => Promise<void>;
  onDuplicate: (source: 'organizer' | 'participant') => Promise<void>;
  duplicatingFrom: string;
  trackShareByEmail: () => void;
  finalAnswerContent: React.ReactNode;
}

export function OrganizerStatusPanel({
  slug,
  pick,
  locale,
  event,
  slotChoices,
  participantTimezone,
  participantCount,
  isDesktopLayout,
  countMap,
  lockedSlotStartUTCList,
  panelState,
  primaryCalendarHref,
  googleAddCalendarURL,
  outlookAddCalendarURL,
  organizerEmailHref,
  duplicatePollEnabled,
  lockSlots,
  setLockSlots,
  locking,
  showFinalizeMode,
  setShowFinalizeMode,
  finalizeError,
  onLock,
  shareStatus,
  onCopyLink,
  onNativeShare,
  onOpenQR,
  onDuplicate,
  duplicatingFrom,
  trackShareByEmail,
  finalAnswerContent,
}: OrganizerStatusPanelProps) {
  const votingOpen = !event.is_locked;
  const selectedSlotChoices = slotChoices.filter((slot) => lockSlots.includes(slot.slot_start_utc));
  const finalizeButtonLabel = votingOpen
    ? lockSlots.length > 0
      ? pick('Close voting and lock selected times', 'Закрити голосування й зафіксувати вибраний час')
      : pick('Close voting without final time', 'Закрити голосування без фінального часу')
    : lockSlots.length > 0
      ? pick('Update locked time', 'Оновити зафіксований час')
      : pick('Clear locked time', 'Очистити фінальний час');

  return (
    <section
      className={`border border-emerald-100 bg-white shadow-panel ${
        event.is_locked ? 'rounded-2xl p-3' : 'rounded-3xl p-4'
      }`}
    >
      {votingOpen && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-amber-900">{pick('Event status', 'Статус події')}</p>
              <p className="mt-1 text-xs text-amber-800">
                {pick('Voting is open. Close voting when responses are ready.', 'Голосування відкрите. Закрийте голосування, коли відповіді зібрані.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFinalizeMode((c) => !c)}
              className="touch-target rounded-xl border border-amber-300 bg-white px-3 text-xs font-semibold text-amber-900"
            >
              {showFinalizeMode ? pick('Cancel close', 'Скасувати закриття') : pick('Close voting', 'Закрити голосування')}
            </button>
          </div>
          {showFinalizeMode && (
            <>
              <p className="mt-3 text-xs text-amber-800">
                {pick(
                  'Pick final times only if you want to lock a specific answer. Leave everything unchecked to close voting without one.',
                  'Оберіть фінальні слоти, лише якщо хочете зафіксувати конкретну відповідь. Залиште все без позначок, щоб закрити голосування без фінального часу.'
                )}
              </p>
              {lockSlots.length > 0 && (
                <div className="surface-muted mt-3 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      {pick('Selected final slots', 'Обрані фінальні слоти')}: {lockSlots.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => setLockSlots([])}
                      className="text-xs font-semibold text-amber-900 underline underline-offset-2"
                    >
                      {pick('Clear selection', 'Очистити вибір')}
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selectedSlotChoices.map((slot) => (
                      <span key={slot.slot_start_utc} className="rounded-full border border-emerald-200 bg-white px-2 py-1 text-2xs text-ink">
                        {formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="max-h-52 overflow-auto rounded-xl border border-emerald-200 bg-white p-2">
                  {slotChoices.map((slot) => (
                    <label
                      key={slot.slot_start_utc}
                      className={`flex items-start gap-2 rounded-lg px-2 py-2 text-xs ${
                        lockSlots.includes(slot.slot_start_utc) ? 'bg-emerald-50 text-emerald-900' : 'text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={lockSlots.includes(slot.slot_start_utc)}
                        onChange={(e) =>
                          setLockSlots((prev) =>
                            e.target.checked ? [...prev, slot.slot_start_utc] : prev.filter((s) => s !== slot.slot_start_utc)
                          )
                        }
                      />
                      <span>{formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void onLock()}
                  disabled={locking}
                  className="touch-target rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {locking ? pick('Closing...', 'Закриваємо...') : finalizeButtonLabel}
                </button>
              </div>
              {lockSlots.length === 0 && (
                <p className="mt-2 text-xs font-medium text-amber-800">
                  {pick(
                    'No slot selected. Finalizing now will close voting without a locked time.',
                    'Слот не обрано. Якщо завершити зараз, голосування закриється без зафіксованого часу.'
                  )}
                </p>
              )}
              {finalizeError ? <p data-testid="organizer-finalize-error" className="surface-danger mt-2 rounded-lg px-3 py-2 text-xs">{finalizeError}</p> : null}
            </>
          )}
        </div>
      )}
      {event.is_locked && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-emerald-900">{pick('Final time locked', 'Фінальний час зафіксовано')}</p>
              <p className="mt-1 text-xs text-emerald-800">
                {pick('Need to adjust it? Update the locked slots below.', 'Потрібно змінити? Оновіть фінальні слоти нижче.')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowFinalizeMode((c) => !c)}
              className="touch-target rounded-xl border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-900"
            >
              {showFinalizeMode ? pick('Cancel edit', 'Скасувати редагування') : pick('Edit final time', 'Змінити фінальний час')}
            </button>
          </div>
          {showFinalizeMode && (
            <>
              {lockSlots.length > 0 && (
                <div className="surface-muted mt-3 rounded-xl p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-ink">
                      {pick('Selected final slots', 'Обрані фінальні слоти')}: {lockSlots.length}
                    </p>
                    <button
                      type="button"
                      onClick={() => setLockSlots([])}
                      className="text-xs font-semibold text-emerald-900 underline underline-offset-2"
                    >
                      {pick('Clear selection', 'Очистити вибір')}
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selectedSlotChoices.map((slot) => (
                      <span key={slot.slot_start_utc} className="rounded-full border border-emerald-200 bg-white px-2 py-1 text-2xs text-ink">
                        {formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-2 grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="max-h-52 overflow-auto rounded-xl border border-emerald-200 bg-white p-2">
                  {slotChoices.map((slot) => (
                    <label
                      key={slot.slot_start_utc}
                      className={`flex items-start gap-2 rounded-lg px-2 py-2 text-xs ${
                        lockSlots.includes(slot.slot_start_utc) ? 'bg-emerald-50 text-emerald-900' : 'text-slate-700'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={lockSlots.includes(slot.slot_start_utc)}
                        onChange={(e) =>
                          setLockSlots((prev) =>
                            e.target.checked ? [...prev, slot.slot_start_utc] : prev.filter((s) => s !== slot.slot_start_utc)
                          )
                        }
                      />
                      <span>{formatSlotChoice(slot, countMap.get(slot.slot_start_utc), participantTimezone, locale, pick)}</span>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void onLock()}
                  disabled={locking}
                  className="touch-target rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {locking ? pick('Updating...', 'Оновлюємо...') : finalizeButtonLabel}
                </button>
              </div>
              {lockSlots.length === 0 && (
                <p className="mt-2 text-xs text-emerald-800">
                  {pick(
                    'No slot selected. Updating now will clear the locked time.',
                    'Слот не обрано. Оновлення зараз прибере фінальний час.'
                  )}
                </p>
              )}
              {finalizeError ? <p data-testid="organizer-finalize-error" className="surface-danger mt-2 rounded-lg px-3 py-2 text-xs">{finalizeError}</p> : null}
            </>
          )}
        </div>
      )}
      {finalAnswerContent}
      <section
        data-testid="organizer-share-panel"
        className={`${event.is_locked ? 'mt-3 rounded-3xl border border-emerald-200 bg-canvas/50 p-4' : 'mt-3 rounded-2xl border border-emerald-100 bg-canvas/40 p-3'}`}
      >
        <p className={`mb-2 ${event.is_locked ? 'text-sm font-semibold text-ink' : 'text-xs font-semibold uppercase tracking-wide text-slate-600'}`}>
          {event.is_locked ? pick('Share the answer', 'Поділіться відповіддю') : pick('Share event', 'Поділитися подією')}
        </p>
        <p className="mb-2 text-xs text-slate-500">
          {event.is_locked
            ? pick('Send the locked time or add it to calendar.', 'Надішліть зафіксований час або додайте його в календар.')
            : participantCount > 0
              ? pick(`${participantCount} responses so far`, `${participantCount} відповідей наразі`)
              : pick('0 responses so far', '0 відповідей наразі')}
        </p>
        {panelState === 'collecting' && (
          <>
            <button type="button" onClick={() => void onCopyLink()} className="touch-target w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white">
              {shareStatus === 'copied' ? pick('Link copied', 'Посилання скопійовано') : pick('Copy link', 'Копіювати посилання')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-1">
              <button type="button" onClick={() => void onNativeShare()} className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink">
                {pick('Share', 'Поділитися')}
              </button>
            </div>
          </>
        )}
        {panelState === 'ready_to_finalize' && (
          <>
            <button type="button" onClick={() => setShowFinalizeMode((c) => !c)} className="touch-target w-full rounded-lg bg-amber-500 px-3 text-sm font-semibold text-white">
              {showFinalizeMode ? pick('Hide finalize options', 'Сховати параметри завершення') : pick('Finalize event', 'Завершити подію')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => void onCopyLink()} className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink">
                {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
              </button>
              <button type="button" onClick={() => void onNativeShare()} className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink">
                {pick('Share event', 'Поділитися подією')}
              </button>
            </div>
          </>
        )}
        {panelState === 'finalized' && (
          <>
            <button type="button" onClick={() => void onCopyLink()} className="touch-target w-full rounded-lg bg-accent px-3 text-sm font-semibold text-white">
              {shareStatus === 'copied' ? pick('Link copied', 'Посилання скопійовано') : pick('Copy answer link', 'Копіювати посилання на відповідь')}
            </button>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <button type="button" onClick={() => void onNativeShare()} className="touch-target rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink">
                {pick('Share final answer', 'Поділитися фінальною відповіддю')}
              </button>
              {primaryCalendarHref ? (
                <a
                  href={primaryCalendarHref}
                  target={primaryCalendarHref.startsWith('http') ? '_blank' : undefined}
                  rel={primaryCalendarHref.startsWith('http') ? 'noreferrer' : undefined}
                  onClick={() => trackEvent('calendar_add_clicked', { poll_id: slug, provider: googleAddCalendarURL ? 'google' : outlookAddCalendarURL ? 'outlook' : 'ics', surface: 'organizer_share_block' })}
                  className="touch-target inline-flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-3 text-xs font-semibold text-ink"
                >
                  {pick('Add to calendar', 'Додати в календар')}
                </a>
              ) : null}
            </div>
          </>
        )}
        <p className="mt-2 text-xs text-slate-600">
          {panelState === 'collecting'
            ? pick('No signup required. Copy the link now, then return when responses come in.', 'Реєстрація не потрібна. Скопіюйте посилання зараз і поверніться, коли надійдуть відповіді.')
            : panelState === 'ready_to_finalize'
              ? pick('Enough responses are in. Review the best spots and lock the answer.', 'Відповідей уже достатньо. Перегляньте найкращі слоти й зафіксуйте відповідь.')
              : pick('Locked time is ready. Share it once and move on.', 'Зафіксований час готовий. Поділіться ним один раз і завершіть.')}
        </p>
        {panelState !== 'finalized' && (
          <details className="mt-3 rounded-xl border border-emerald-100 bg-white p-3">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-wide text-slate-600">
              {pick('More share options', 'Більше варіантів поширення')}
            </summary>
            <div className={`mt-3 grid gap-2 ${isDesktopLayout ? 'grid-cols-2' : 'sm:grid-cols-3'}`}>
              <button type="button" onClick={() => void onCopyLink()} className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                {shareStatus === 'copied' ? pick('Copied', 'Скопійовано') : pick('Copy link', 'Копіювати посилання')}
              </button>
              <button type="button" onClick={() => void onNativeShare()} className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                {pick('Share', 'Поділитися')}
              </button>
              <a href={organizerEmailHref} onClick={trackShareByEmail} className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                {pick('Email', 'Email')}
              </a>
              <button type="button" onClick={() => void onOpenQR()} className="touch-target rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                {pick('QR code', 'QR-код')}
              </button>
              {votingOpen && duplicatePollEnabled && (
                <button type="button" onClick={() => void onDuplicate('organizer')} disabled={duplicatingFrom !== 'idle'} className="touch-target rounded-lg border border-emerald-300 px-2 text-xs font-semibold text-emerald-800 disabled:opacity-50">
                  {duplicatingFrom === 'organizer' ? pick('Duplicating...', 'Дублюємо...') : pick('Duplicate this event', 'Дублювати цю подію')}
                </button>
              )}
              {event.is_locked && lockedSlotStartUTCList.length > 0 && (
                <>
                  <a
                    href={icsUrl(slug)}
                    onClick={() => { trackEvent('ics_downloaded', { event_slug: slug }); trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'ics', surface: 'organizer_share_block' }); }}
                    className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink"
                  >
                    {pick('Download ICS', 'Завантажити ICS')}
                  </a>
                  {googleAddCalendarURL && (
                    <a href={googleAddCalendarURL} target="_blank" rel="noreferrer" onClick={() => trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'google', surface: 'organizer_share_block' })} className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                      {pick('Add to Google', 'Додати в Google')}
                    </a>
                  )}
                  {outlookAddCalendarURL && (
                    <a href={outlookAddCalendarURL} target="_blank" rel="noreferrer" onClick={() => trackEvent('calendar_add_clicked', { poll_id: slug, provider: 'outlook', surface: 'organizer_share_block' })} className="touch-target flex items-center justify-center rounded-lg border border-emerald-200 bg-white px-2 text-xs font-semibold text-ink">
                      {pick('Add to Outlook', 'Додати в Outlook')}
                    </a>
                  )}
                </>
              )}
            </div>
          </details>
        )}
        {shareStatus === 'error' && (
          <p className="mt-2 text-xs text-rose-700">{pick('Copy failed in this browser.', 'Копіювання не вдалося у цьому браузері.')}</p>
        )}
      </section>
    </section>
  );
}
