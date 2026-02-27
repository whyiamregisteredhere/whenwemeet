import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { createGroupEvent, getGroup, getGroupHistory } from '../api/client';
import type { CreateGroupEventResponse, GroupHistoryEvent, GroupSummary } from '../types/api';
import { saveOrganizerEvent, saveOrganizerToken } from '../lib/sessionStore';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { UITemplateSwitcher } from '../components/UITemplateSwitcher';
import { useUiTemplate } from '../lib/uiTemplate';

type HistoryFilter = 'all' | 'recurring';
type CreateType = 'recurring' | 'one_time';

function formatWhen(rawISO: string): string {
  const value = new Date(rawISO);
  if (Number.isNaN(value.getTime())) {
    return rawISO;
  }
  return value.toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}

function shortType(type: 'one_time' | 'recurring'): string {
  return type === 'one_time' ? 'One-time' : 'Recurring';
}

export function GroupPage() {
  const { template: uiTemplate } = useUiTemplate();
  const { group_slug: groupSlug = '' } = useParams();
  const [group, setGroup] = useState<GroupSummary | null>(null);
  const [events, setEvents] = useState<GroupHistoryEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<HistoryFilter>('all');
  const [titleInput, setTitleInput] = useState('');
  const [createType, setCreateType] = useState<CreateType>('recurring');
  const [creating, setCreating] = useState(false);
  const [createdEvent, setCreatedEvent] = useState<CreateGroupEventResponse | null>(null);
  const quickPresets: Array<{ label: string; title: string; type: CreateType }> = [
    { label: 'Weekly sync', title: 'Weekly sync', type: 'recurring' },
    { label: 'Interview loop', title: 'Interview loop', type: 'one_time' },
    { label: 'Study group', title: 'Study group', type: 'recurring' }
  ];

  const historyTitle = useMemo(() => (filter === 'recurring' ? 'Recurring poll history' : 'Group history'), [filter]);
  const isCompactTemplate = uiTemplate === 'compact';

  useEffect(() => {
    if (!groupSlug) {
      setLoading(false);
      setError('Group not found');
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);

    const typeFilter = filter === 'recurring' ? 'recurring' : undefined;
    Promise.all([getGroup(groupSlug), getGroupHistory(groupSlug, typeFilter)])
      .then(([groupResponse, historyResponse]) => {
        if (!active) {
          return;
        }
        setGroup(groupResponse.group);
        setEvents(historyResponse.events);
        const defaultType = groupResponse.group.default_event_type === 'one_time' ? 'one_time' : 'recurring';
        setCreateType(defaultType);
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : 'Unable to load group.');
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [groupSlug, filter]);

  async function onCreateFromGroup() {
    if (!groupSlug) {
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const response = await createGroupEvent(groupSlug, {
        title: titleInput.trim() || undefined,
        event_type: createType
      });
      saveOrganizerToken(response.slug, response.organizer_token);
      saveOrganizerEvent({
        slug: response.slug,
        title: response.event.title,
        eventType: response.event.event_type,
        shareUrl: response.share_url
      });
      setCreatedEvent(response);
      setTitleInput('');
      const refreshed = await getGroupHistory(groupSlug, filter === 'recurring' ? 'recurring' : undefined);
      setEvents(refreshed.events);
      setGroup(refreshed.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create event from group defaults.');
    } finally {
      setCreating(false);
    }
  }

  async function onCreateFromPreset(preset: { title: string; type: CreateType }) {
    if (creating) {
      return;
    }
    setTitleInput(preset.title);
    setCreateType(preset.type);
    setCreating(true);
    setError(null);
    try {
      const response = await createGroupEvent(groupSlug, {
        title: preset.title,
        event_type: preset.type
      });
      saveOrganizerToken(response.slug, response.organizer_token);
      saveOrganizerEvent({
        slug: response.slug,
        title: response.event.title,
        eventType: response.event.event_type,
        shareUrl: response.share_url
      });
      setCreatedEvent(response);
      setTitleInput('');
      const refreshed = await getGroupHistory(groupSlug, filter === 'recurring' ? 'recurring' : undefined);
      setEvents(refreshed.events);
      setGroup(refreshed.group);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create event from group defaults.');
    } finally {
      setCreating(false);
    }
  }

  if (loading) {
    return (
      <main className={`min-h-screen bg-canvas font-body text-ink ${isCompactTemplate ? 'px-3 py-5 sm:px-4 sm:py-6' : 'px-4 py-8'}`}>
        <div className="mx-auto max-w-6xl rounded-3xl border border-emerald-100 bg-white p-6 shadow-panel">
          <h1 className="text-2xl font-bold text-ink">Loading group...</h1>
        </div>
      </main>
    );
  }

  if (error || !group) {
    return (
      <main className={`min-h-screen bg-canvas font-body text-ink ${isCompactTemplate ? 'px-3 py-5 sm:px-4 sm:py-6' : 'px-4 py-8'}`}>
        <div className="mx-auto max-w-6xl rounded-3xl border border-rose-200 bg-white p-6 shadow-panel">
          <h1 className="text-2xl font-bold text-ink">Group unavailable</h1>
          <p className="mt-2 text-sm text-slate-700">{error || 'This group does not exist yet.'}</p>
          <div className="mt-4">
            <Link to="/" className="rounded-lg border border-emerald-300 px-3 py-2 text-sm font-semibold text-emerald-800">
              Back to create
            </Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className={`min-h-screen bg-canvas font-body text-ink ${isCompactTemplate ? 'px-3 py-5 sm:px-4 sm:py-6' : 'px-4 py-8'}`}>
      <div className={`mx-auto flex max-w-6xl flex-col ${isCompactTemplate ? 'gap-3' : 'gap-4'}`}>
        <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="inline-flex rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                Group space
              </p>
              <h1 className="mt-2 text-3xl font-bold text-ink">{group.name}</h1>
              {group.description && <p className="mt-1 text-sm text-slate-700">{group.description}</p>}
            </div>
            <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-[minmax(180px,220px)_auto] sm:items-center">
              <div className="w-full max-w-full sm:w-[200px]">
                <LanguageSwitcher />
              </div>
              <ThemeSwitcher />
            </div>
            <details className="w-full rounded-xl border border-emerald-100 bg-canvas/40 p-2 sm:w-auto">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">Layout template</summary>
              <div className="mt-2">
                <UITemplateSwitcher />
              </div>
            </details>
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-xs font-semibold text-slate-700">
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1">Timezone: {group.event_timezone}</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1">Default type: {shortType(group.default_event_type)}</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1">Duration: {group.slot_duration_minutes} min</span>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1">Total polls: {group.event_count}</span>
          </div>
        </section>

        <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Create from group</p>
          <p className="mt-1 text-sm text-slate-700">Reuse this group default setup for the next scheduling poll.</p>
          <div className="mt-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">Quick start</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              {quickPresets.map((preset) => (
                <button
                  key={`${preset.label}-${preset.type}`}
                  type="button"
                  disabled={creating}
                  onClick={() => void onCreateFromPreset({ title: `${group.name} ${preset.title.toLowerCase()}`, type: preset.type })}
                  className="touch-target rounded-lg border border-emerald-300 bg-white px-3 text-xs font-semibold text-emerald-800 disabled:opacity-50"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_auto]">
            <label className="grid gap-1 text-xs text-slate-600">
              <span>Poll title (optional)</span>
              <input
                type="text"
                value={titleInput}
                onChange={(event) => setTitleInput(event.target.value)}
                placeholder={`${group.name} weekly sync`}
                className="h-10 rounded-lg border border-emerald-200 px-3 text-sm"
              />
            </label>
            <label className="grid gap-1 text-xs text-slate-600">
              <span>Event type</span>
              <select
                value={createType}
                onChange={(event) => setCreateType(event.target.value === 'one_time' ? 'one_time' : 'recurring')}
                className="h-10 rounded-lg border border-emerald-200 px-3 text-sm"
              >
                <option value="recurring">Recurring</option>
                <option value="one_time">One-time</option>
              </select>
            </label>
            <button
              type="button"
              onClick={() => void onCreateFromGroup()}
              disabled={creating}
              className="h-10 rounded-lg bg-emerald-600 px-3 text-sm font-semibold text-white disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create from group defaults'}
            </button>
          </div>
          {createdEvent && (
            <div className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800">
              <p className="font-semibold">Created from group: {group.name}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Link to={`/e/${createdEvent.slug}?organizer_token=${createdEvent.organizer_token}`} className="rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold">
                  Open poll
                </Link>
                <a href={createdEvent.share_url} className="rounded-lg border border-emerald-300 bg-white px-3 py-1 text-xs font-semibold">
                  Share URL
                </a>
              </div>
            </div>
          )}
        </section>

        <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-ink">{historyTitle}</h2>
            <div className="inline-flex rounded-lg border border-emerald-200 p-1 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setFilter('all')}
                className={`rounded-md px-2 py-1 ${filter === 'all' ? 'bg-emerald-600 text-white' : 'text-slate-700'}`}
              >
                All events
              </button>
              <button
                type="button"
                onClick={() => setFilter('recurring')}
                className={`rounded-md px-2 py-1 ${filter === 'recurring' ? 'bg-emerald-600 text-white' : 'text-slate-700'}`}
              >
                Recurring only
              </button>
            </div>
          </div>
          {events.length === 0 ? (
            <p className="mt-3 text-sm text-slate-700">No polls yet for this group. Create the first one above.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {events.map((entry) => (
                <li key={entry.slug} className="rounded-xl border border-emerald-100 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-ink">{entry.title}</p>
                      <p className="text-xs text-slate-600">
                        {shortType(entry.event_type)} · Participants: {entry.participant_count} · Created {formatWhen(entry.created_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${entry.is_locked ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-800'}`}>
                        {entry.is_locked ? 'Locked' : 'Voting open'}
                      </span>
                      <Link to={`/e/${entry.slug}`} className="rounded-lg border border-emerald-300 px-2 py-1 text-xs font-semibold text-emerald-800">
                        Open
                      </Link>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  );
}
