import { Link } from 'react-router-dom';
import type { LiveSyncTransport } from './eventPageUtils';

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
          Why whenwemeet.io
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
