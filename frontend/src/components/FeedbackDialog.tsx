import { FormEvent, useEffect, useRef, useState } from 'react';
import { submitFeedback } from '../api/client';
import type {
  FeedbackCategory,
  FeedbackEventState,
  FeedbackSentiment,
  FeedbackSourceMoment,
  FeedbackSourceSurface,
  FeedbackViewportClass
} from '../types/api';
import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { useTurnstile } from '../lib/useTurnstile';
import { useDialogA11y } from '../lib/useDialogA11y';

type FeedbackDialogProps = {
  open: boolean;
  onClose: () => void;
  sourceSurface: FeedbackSourceSurface;
  sourceMoment?: FeedbackSourceMoment;
  eventSlug?: string;
  isOrganizerView?: boolean;
  eventState?: FeedbackEventState;
  onSubmitted?: () => void;
};

const CATEGORY_OPTIONS: Array<{ value: FeedbackCategory; english: string; ukrainian: string }> = [
  { value: 'confusing', english: 'Something was confusing', ukrainian: 'Щось було незрозуміло' },
  { value: 'feature_request', english: 'Feature I’d like', ukrainian: 'Хотів би таку функцію' },
  { value: 'broken', english: 'Something is broken', ukrainian: 'Щось не працює' }
];

const SENTIMENT_OPTIONS: Array<{ value: FeedbackSentiment; english: string; ukrainian: string }> = [
  { value: 'easy', english: 'Easy', ukrainian: 'Легко' },
  { value: 'confusing', english: 'Confusing', ukrainian: 'Заплутано' },
  { value: 'broken', english: 'Broken', ukrainian: 'Зламано' }
];

function detectViewportClass(): FeedbackViewportClass {
  if (typeof window === 'undefined') {
    return 'desktop';
  }
  if (window.innerWidth < 768) {
    return 'mobile';
  }
  if (window.innerWidth < 1200) {
    return 'tablet';
  }
  return 'desktop';
}

export function FeedbackDialog({
  open,
  onClose,
  sourceSurface,
  sourceMoment = 'manual_footer',
  eventSlug,
  isOrganizerView = false,
  eventState,
  onSubmitted
}: FeedbackDialogProps) {
  const { locale, pick } = useI18n();
  const { preference } = useTheme();
  const { runChallenge: runFeedbackChallenge } = useTurnstile('feedback');
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const [category, setCategory] = useState<FeedbackCategory | ''>('');
  const [sentiment, setSentiment] = useState<FeedbackSentiment | ''>('');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useDialogA11y(open, dialogRef, onClose, { initialFocusRef: closeRef });

  useEffect(() => {
    if (!open) {
      setCategory('');
      setSentiment('');
      setMessage('');
      setError('');
      setSubmitting(false);
    }
  }, [open]);

  const canSubmit = category !== '' || message.trim().length > 0;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || submitting) {
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      let turnstileToken: string | undefined;
      try {
        turnstileToken = await runFeedbackChallenge();
      } catch (err) {
        setError(err instanceof Error ? pick('Security check failed. Please try again.', 'Перевірка безпеки не вдалася. Спробуйте ще раз.') : pick('Could not send feedback', 'Не вдалося надіслати відгук'));
        setSubmitting(false);
        return;
      }
      await submitFeedback({
        category: category || undefined,
        sentiment: sentiment || undefined,
        message: message.trim() || undefined,
        turnstile_token: turnstileToken,
        source_surface: sourceSurface,
        source_moment: sourceMoment,
        event_slug: eventSlug,
        is_organizer_view: isOrganizerView,
        locale,
        theme: preference,
        viewport_class: detectViewportClass(),
        event_state: eventState
      });
      onSubmitted?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : pick('Could not send feedback', 'Не вдалося надіслати відгук'));
      setSubmitting(false);
    }
  }

  if (!open) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        aria-label={pick('Close feedback', 'Закрити відгук')}
        onClick={onClose}
        data-dialog-allow-interaction="true"
        className="fixed inset-0 z-40 bg-black/30"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={pick('Send feedback', 'Надіслати відгук')}
        tabIndex={-1}
        className="safe-bottom-sheet fixed inset-x-0 bottom-0 z-50 rounded-t-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[460px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-base font-semibold text-ink">{pick('Send feedback', 'Надіслати відгук')}</p>
            <p className="mt-1 text-xs text-slate-600">{pick('Anything confusing or missing?', 'Щось було незрозуміло або бракує?')}</p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} className="touch-target rounded-md px-2 py-1 text-xs text-slate-600">
            {pick('Close', 'Закрити')}
          </button>
        </div>

        <form className="grid gap-3" onSubmit={onSubmit}>
          <fieldset className="grid gap-2">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('How did it feel?', 'Як це відчувалося?')}</legend>
            <div className="grid grid-cols-3 gap-2">
              {SENTIMENT_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setSentiment(option.value)}
                  className={`rounded-lg border px-3 py-2 text-xs font-semibold ${
                    sentiment === option.value ? 'border-emerald-400 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-700'
                  }`}
                >
                  {pick(option.english, option.ukrainian)}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="grid gap-2">
            <legend className="text-xs font-semibold uppercase tracking-wide text-slate-600">{pick('What should we know?', 'Що нам варто знати?')}</legend>
            <div className="grid gap-2">
              {CATEGORY_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700">
                  <input
                    type="radio"
                    name="feedback-category"
                    value={option.value}
                    checked={category === option.value}
                    onChange={() => setCategory(option.value)}
                    className="mt-0.5"
                  />
                  <span>{pick(option.english, option.ukrainian)}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="grid gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-600">
              {pick('Optional details', 'Додаткові деталі')}
            </span>
            <textarea
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              maxLength={2000}
              rows={5}
              className="w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-sm text-ink outline-none ring-0 placeholder:text-slate-400 focus:border-emerald-400"
              placeholder={pick('What happened or what would have helped?', 'Що сталося або що могло б допомогти?')}
            />
          </label>

          {error ? <p className="text-xs text-rose-700">{error}</p> : null}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500">{pick('Plain text only. Do not include sensitive information.', 'Лише звичайний текст. Не додавайте конфіденційні дані.')}</p>
            <button
              type="submit"
              disabled={!canSubmit || submitting}
              className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white disabled:opacity-50"
            >
              {submitting ? pick('Sending...', 'Надсилання...') : pick('Send feedback', 'Надіслати відгук')}
            </button>
          </div>
        </form>
      </div>
    </>
  );
}
