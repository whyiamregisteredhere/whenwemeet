import { Link } from 'react-router-dom';

import { usePageMetadata } from '../lib/metadata';

const TRUST_CHIPS = ['No signup', 'Works on mobile', 'Timezone-safe', 'Under 30 seconds'] as const;

const HOW_STEPS = [
  { title: 'Create poll', body: 'Pick times in seconds' },
  { title: 'Share link', body: 'Send it anywhere' },
  { title: 'Decide', body: 'See the best time' }
] as const;

function SimpleNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <Link to="/" className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink no-underline">
          whenwemeet.io
        </Link>
        <div className="flex items-center gap-4 text-[12px] font-semibold uppercase tracking-[0.16em]">
          <Link to="/why-whenwemeet" className="text-ink underline">
            Why
          </Link>
          <Link
            to="/"
            className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-[12px] font-semibold uppercase tracking-[0.12em] text-white no-underline"
          >
            Create event
          </Link>
        </div>
      </div>
    </header>
  );
}

export function WhyWhenWeMeetPage() {
  usePageMetadata({
    title: 'Why WhenWeMeet | Pick a time fast',
    description: 'Create a poll, share one link, decide clearly. No signup required.',
    path: '/why-whenwemeet',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-white text-ink">
      <SimpleNav />

      <div className="mx-auto flex max-w-5xl flex-col gap-14 px-4 py-12 sm:px-6 lg:px-8">
        <section className="grid gap-8">
          <div className="max-w-2xl">
            <h1 className="text-[40px] font-semibold leading-[1.05] text-ink sm:text-[52px]">Pick a time. Fast.</h1>
            <p className="mt-3 text-[18px] leading-7 text-slate-700 sm:text-[20px]">
              Create a poll, share one link, decide clearly.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link
                to="/"
                className="inline-flex h-12 items-center justify-center rounded-xl bg-accent px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
              >
                Create event
              </Link>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {TRUST_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-slate-300 bg-white px-3 py-1 text-xs font-semibold uppercase tracking-[0.06em] text-slate-600"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="border-t border-slate-200 pt-10">
          <h2 className="text-[22px] font-semibold text-ink">How it works</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            {HOW_STEPS.map((step) => (
              <div key={step.title} className="border-t border-slate-200 pt-3">
                <p className="text-sm font-semibold text-ink">{step.title}</p>
                <p className="mt-1 text-sm text-slate-600">{step.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t border-slate-200 pt-10">
          <h2 className="text-[22px] font-semibold text-ink">Product proof</h2>
          <div className="mt-3 grid gap-2 text-sm text-slate-700">
            <p>A simple grid with time options across days.</p>
            <p>Cells show who can make it.</p>
            <p>The strongest overlap stands out instantly.</p>
          </div>
        </section>

        <section className="border-t border-slate-200 pt-10">
          <h2 className="text-[24px] font-semibold text-ink">Create the poll. Get the answer.</h2>
          <div className="mt-4">
            <Link
              to="/"
              className="inline-flex h-12 items-center justify-center rounded-xl bg-accent px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
            >
              Create event
            </Link>
          </div>
        </section>
      </div>
    </main>
  );
}
