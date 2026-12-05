// "Plan the next one" from a decided group card in Telegram (docs/TELEGRAM_BOT.md). Nothing to
// fill in: the server copies the event a week or more later and posts its card in the group,
// then the Mini App closes.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { planNextTelegramEvent } from '../api/client';
import { useI18n } from '../lib/i18n';
import { saveOrganizerEvent, saveOrganizerToken } from '../lib/sessionStore';
import { closeTelegram, isTelegram, telegramHaptic, telegramInitData } from '../lib/telegram';

type State = { kind: 'working' } | { kind: 'posted' } | { kind: 'error'; message: string };

export function TelegramNextPage() {
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const { pick } = useI18n();
  const [state, setState] = useState<State>({ kind: 'working' });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!isTelegram()) {
      setState({ kind: 'error', message: pick('Open this from Telegram.', 'Відкрийте це з Telegram.') });
      return;
    }
    planNextTelegramEvent(telegramInitData(), slug)
      .then((response) => {
        saveOrganizerToken(response.slug, response.organizer_token);
        saveOrganizerEvent({
          slug: response.slug,
          title: response.event.title,
          eventType: response.event.event_type,
          shareUrl: `${window.location.origin}/s/${response.slug}`,
          createdAt: response.event.created_at
        });
        telegramHaptic('success');
        if (!response.posted_to_group) {
          navigate(`/e/${response.slug}`, { replace: true });
          return;
        }
        setState({ kind: 'posted' });
        closeTelegram();
      })
      .catch((err: unknown) => {
        telegramHaptic('error');
        setState({
          kind: 'error',
          message: err instanceof Error && err.message ? err.message : pick('Could not plan the next one.', 'Не вдалося запланувати наступну.')
        });
      });
  }, [navigate, pick, slug]);

  return (
    <main className="mx-auto max-w-md px-4 py-10" data-testid="telegram-next" data-state={state.kind}>
      {state.kind === 'working' && <p className="text-base text-slate-700">{pick('Posting the next one…', 'Публікуємо наступну…')}</p>}
      {state.kind === 'posted' && (
        <p className="text-base text-slate-700">
          {pick('The next one is in the group. You can close this.', 'Наступна вже в групі. Це вікно можна закрити.')}
        </p>
      )}
      {state.kind === 'error' && (
        <>
          <p role="alert" className="text-base text-rose-700">{state.message}</p>
          <Link
            to={`/e/${slug}`}
            className="touch-target mt-4 inline-flex w-full items-center justify-center rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold text-ink"
          >
            {pick('Open event', 'Відкрити подію')}
          </Link>
        </>
      )}
    </main>
  );
}
