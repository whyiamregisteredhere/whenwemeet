import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { useI18n } from '../lib/i18n';
import { usePageMetadata } from '../lib/metadata';

export function ShareRedirectPage() {
  const navigate = useNavigate();
  const params = useParams();
  const slug = params.slug ?? '';
  const { pick } = useI18n();

  usePageMetadata({
    title: pick('Open event | whenwemeet.io', 'Відкрити подію | whenwemeet.io'),
    description: pick(
      'Open this event and vote in one tap.',
      'Відкрийте цю подію та проголосуйте в один дотик.'
    ),
    robots: 'noindex,nofollow,noarchive',
    path: `/s/${slug}`,
    image: `/og/events/${slug}.png`
  });

  useEffect(() => {
    if (!slug) {
      navigate('/', { replace: true });
      return;
    }
    navigate(`/e/${slug}`, { replace: true });
  }, [navigate, slug]);

  return (
    <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
      <div className="mx-auto max-w-4xl rounded-2xl border border-emerald-100 bg-white p-6 shadow-panel">
        {pick('Opening event...', 'Відкриваємо подію...')}
      </div>
    </main>
  );
}
