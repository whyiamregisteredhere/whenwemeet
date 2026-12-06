import { useMemo, useState } from 'react';
import { ApiError, updateEventDays } from '../api/client';
import { getIntlLocale, useI18n } from '../lib/i18n';
import type { EventSlot } from '../types/api';

type Props = {
  slug: string;
  eventType: 'one_time' | 'recurring';
  timezone: string;
  slots: EventSlot[];
  organizerToken?: string;
  onSaved: () => void | Promise<unknown>;
};

// Monday first, as the create form lists weekdays.
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];

function localDate(iso: string, timezone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso));
}

const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

/**
 * Lets the organizer fix the days a poll offers after creating it: votes on days that stay are
 * kept, and the share link does not change. Added days get the times the poll already has.
 */
export default function EditEventDays({ slug, eventType, timezone, slots, organizerToken, onSaved }: Props) {
  const { pick, locale } = useI18n();
  const recurring = eventType === 'recurring';
  const currentDays = useMemo(() => {
    const days = new Set<string>();
    for (const slot of slots) {
      const date = localDate(slot.slot_start_utc, timezone);
      days.add(recurring ? String(weekdayOf(date)) : date);
    }
    return [...days].sort();
  }, [slots, timezone, recurring]);

  const [draft, setDraft] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const days = draft ?? currentDays;
  const changed = draft !== null && draft.join() !== currentDays.join();
  const removesDays = changed && currentDays.some((day) => !days.includes(day));
  const today = localDate(new Date().toISOString(), timezone);
  const intlLocale = getIntlLocale(locale);

  const update = (next: string[]) => {
    setDraft([...new Set(next)].sort());
    setError(null);
    setSaved(false);
  };

  async function save() {
    if (days.length === 0) {
      setError(pick('Pick at least one day.', 'Виберіть хоча б один день.'));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await updateEventDays(
        slug,
        recurring ? { recurring_weekdays: days.map(Number) } : { one_time_dates: days },
        organizerToken
      );
      await onSaved();
      setDraft(null);
      setSaved(true);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : pick('Could not save days.', 'Не вдалося зберегти дні.'));
    } finally {
      setSaving(false);
    }
  }

  const dateLabel = (date: string) =>
    new Date(`${date}T12:00:00Z`).toLocaleDateString(intlLocale, { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' });
  const weekdayLabel = (dow: number) =>
    new Date(Date.UTC(2024, 0, 7 + dow)).toLocaleDateString(intlLocale, { timeZone: 'UTC', weekday: 'short' });

  return (
    <details data-testid="edit-event-days" className="rounded-lg border border-emerald-200 bg-white px-3 py-2">
      <summary className="cursor-pointer text-xs font-semibold text-emerald-800">{pick('Change days', 'Змінити дні')}</summary>
      <div className="mt-2 grid gap-2">
        {recurring ? (
          <div className="flex flex-wrap gap-1" role="group" aria-label={pick('Days', 'Дні')}>
            {WEEKDAYS.map((dow) => {
              const on = days.includes(String(dow));
              return (
                <button
                  key={dow}
                  type="button"
                  aria-pressed={on}
                  onClick={() => update(on ? days.filter((day) => day !== String(dow)) : [...days, String(dow)])}
                  className={`touch-target min-w-11 rounded-lg border px-2 text-xs font-semibold ${on ? 'border-accent bg-accent text-white' : 'border-slate-300 bg-white text-ink'}`}
                >
                  {weekdayLabel(dow)}
                </button>
              );
            })}
          </div>
        ) : (
          <>
            <ul className="flex flex-wrap gap-1">
              {days.map((date) => (
                <li key={date} className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white py-1 pl-3 pr-1 text-xs text-ink">
                  {dateLabel(date)}
                  <button
                    type="button"
                    onClick={() => update(days.filter((day) => day !== date))}
                    aria-label={`${pick('Remove', 'Видалити')} ${dateLabel(date)}`}
                    className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <label className="grid gap-1 text-xs text-slate-600">
              {pick('Add a date', 'Додати дату')}
              <input
                type="date"
                min={today}
                value=""
                onChange={(event) => {
                  if (event.target.value) update([...days, event.target.value]);
                }}
                className="h-10 rounded-lg border border-slate-300 px-3 text-sm"
              />
            </label>
          </>
        )}
        {removesDays && (
          <p className="text-xs text-amber-800">{pick('Votes on removed days will be deleted.', 'Голоси за видалені дні буде видалено.')}</p>
        )}
        <button
          type="button"
          onClick={() => void save()}
          disabled={!changed || saving}
          className="touch-target rounded-lg border border-emerald-300 px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
        >
          {saving ? pick('Saving...', 'Збереження...') : pick('Save days', 'Зберегти дні')}
        </button>
        {error && <p className="text-xs text-rose-700">{error}</p>}
        {!error && saved && <p className="text-xs text-emerald-700">{pick('Days updated.', 'Дні оновлено.')}</p>}
      </div>
    </details>
  );
}
