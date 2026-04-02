import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';

import { restoreOrganizerAccess } from '../api/client';
import { saveOrganizerAccessHint } from '../lib/sessionStore';
import { useI18n } from '../lib/i18n';

export function OrganizerRestorePage() {
  const { pick } = useI18n();
  const { slug = '' } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash.replace(/^#/, '').trim() : '';
    const hashParams = new URLSearchParams(hash);
    const legacySearchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const token = hashParams.get('token')?.trim() || legacySearchParams.get('token')?.trim() || '';
    if (!slug || !token) {
      setError(pick('Organizer link is incomplete.', 'Посилання організатора неповне.'));
      return;
    }
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, document.title, `/restore/${slug}`);
    }
    let active = true;
    restoreOrganizerAccess(slug, token)
      .then(() => {
        if (!active) {
          return;
        }
        saveOrganizerAccessHint(slug);
        navigate(`/e/${slug}?organizer=1`, { replace: true });
      })
      .catch((err) => {
        if (!active) {
          return;
        }
        setError(err instanceof Error ? err.message : pick('Failed to restore organizer access.', 'Не вдалося відновити доступ організатора.'));
      });
    return () => {
      active = false;
    };
  }, [navigate, pick, slug]);

  return (
    <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
      <div className="mx-auto max-w-xl rounded-2xl border border-emerald-100 bg-white p-6 shadow-panel">
        <h1 className="text-2xl font-bold text-ink">
          {error ? pick('Organizer link unavailable', 'Посилання організатора недоступне') : pick('Restoring organizer access...', 'Відновлюємо доступ організатора...')}
        </h1>
        <p className="mt-2 text-sm text-slate-700">
          {error
            ? error
            : pick('Please wait while we restore organizer access for this event.', 'Зачекайте, поки ми відновимо доступ організатора для цієї події.')}
        </p>
        {error ? (
          <div className="mt-4">
            <Link to="/" className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">
              {pick('Back to create page', 'Назад до створення')}
            </Link>
          </div>
        ) : null}
      </div>
    </main>
  );
}
