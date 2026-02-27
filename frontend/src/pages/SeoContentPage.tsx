import { Link, useLocation, useParams } from 'react-router-dom';

import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ThemeSwitcher } from '../components/ThemeSwitcher';
import { UITemplateSwitcher } from '../components/UITemplateSwitcher';
import { usePageMetadata } from '../lib/metadata';
import { getSeoPage, SEO_PAGES } from '../lib/seoPages';
import { useUiTemplate } from '../lib/uiTemplate';

export function SeoContentPage() {
  const { template: uiTemplate } = useUiTemplate();
  const { slug } = useParams();
  const location = useLocation();
  const section = location.pathname.split('/').filter(Boolean)[0];
  const page = getSeoPage(section, slug);

  usePageMetadata(
    page
      ? {
          title: `${page.seoTitle} | whenwemeet.io`,
          description: page.seoDescription,
          path: page.path,
          type: 'article'
        }
      : {
          title: 'Page not found | whenwemeet.io',
          description: 'This page does not exist.',
          path: '/404',
          type: 'website',
          robots: 'noindex,nofollow'
        }
  );

  if (!page) {
    return (
      <main className="min-h-screen bg-canvas px-4 py-8 font-body text-ink">
        <div className="mx-auto max-w-4xl rounded-2xl border border-amber-200 bg-white p-6 shadow-panel">
          <p className="text-xs font-semibold uppercase tracking-wide text-amber-700">Link unavailable</p>
          <h1 className="mt-2 font-display text-3xl text-ink">Page not found</h1>
          <p className="mt-2 text-sm text-slate-700">Try another guide or return to the scheduler.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Link to="/" className="inline-flex h-10 items-center rounded-lg bg-accent px-4 text-sm font-semibold text-white">
              Create event
            </Link>
            <Link to="/guides/timezone" className="inline-flex h-10 items-center rounded-lg border border-emerald-300 px-4 text-sm font-semibold text-emerald-800">
              Open guide
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const related = SEO_PAGES.filter((item) => item.path !== page.path).slice(0, 4);
  const isCompactTemplate = uiTemplate === 'compact';

  return (
    <main className={`min-h-screen bg-canvas font-body text-ink ${isCompactTemplate ? 'px-3 py-5 sm:px-4 sm:py-6' : 'px-4 py-8'}`}>
      <div className={`mx-auto max-w-5xl ${isCompactTemplate ? 'space-y-3' : 'space-y-4'}`}>
        <section className="rounded-3xl border border-emerald-100 bg-white p-4 shadow-panel sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-emerald-700">{page.eyebrow}</p>
            <div className="grid gap-2 sm:grid-cols-[minmax(180px,220px)_auto] sm:items-center">
              <div className="w-full max-w-full sm:w-[200px]">
                <LanguageSwitcher />
              </div>
              <ThemeSwitcher />
            </div>
            <details className="rounded-xl border border-emerald-100 bg-canvas/40 p-2">
              <summary className="cursor-pointer text-xs font-semibold text-slate-700">Layout template</summary>
              <div className="mt-2">
                <UITemplateSwitcher />
              </div>
            </details>
          </div>
          <h1 className="mt-3 font-display text-3xl leading-tight text-ink sm:text-4xl">{page.headline}</h1>
          <p className="mt-3 max-w-3xl text-sm text-slate-700 sm:text-base">{page.intro}</p>
          <div className="mt-4 flex flex-wrap gap-2 text-xs font-semibold text-slate-600">
            <Link to="/" className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1">
              Create event
            </Link>
            <Link to="/about" className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1">
              About
            </Link>
          </div>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">Quick takeaways</h2>
          <ul className="mt-3 grid gap-2">
            {page.bullets.map((bullet) => (
              <li key={bullet} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">
                {bullet}
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">Read next</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {page.links.map((item) => (
              <Link
                key={item.href}
                to={item.href}
                className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-900"
              >
                {item.label}
              </Link>
            ))}
          </div>
        </section>

        <section className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-panel sm:p-6">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">More pages</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {related.map((item) => (
              <Link key={item.path} to={item.path} className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">
                {item.headline}
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
