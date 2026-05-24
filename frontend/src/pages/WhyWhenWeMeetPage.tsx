import { Link } from 'react-router-dom';

import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { usePageMetadata } from '../lib/metadata';

const TRUST_CHIPS = ['No signup', 'Mobile-first', 'Timezone-safe', 'Share by link'] as const;

const HOW_STEPS = [
  { label: 'Set times', title: 'Pick the options once' },
  { label: 'Collect votes', title: 'People respond on one grid' },
  { label: 'Pick the best', title: 'The strongest overlap stands out' }
] as const;

const WHY_POINTS = [
  { label: 'Respond fast', title: 'Voters open the link and respond' },
  { label: 'Local time', title: 'Each person sees times in their timezone' },
  { label: 'One grid', title: 'The group compares availability in one place' }
] as const;

function SimpleNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <Link to="/" className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink no-underline">
          whenwemeet.io
        </Link>
        <Link
          to="/"
          className="inline-flex h-10 items-center justify-center rounded-xl bg-accent px-4 text-[12px] font-semibold uppercase tracking-[0.12em] text-white no-underline"
        >
          Create event
        </Link>
      </div>
    </header>
  );
}

function ProofGrid() {
  return (
    <div className="rounded-[28px] border border-slate-200 bg-white p-4 shadow-[0_18px_40px_rgba(20,32,25,0.06)] sm:p-5">
      <div className="grid grid-cols-[72px_repeat(3,minmax(0,1fr))] gap-2 text-xs text-slate-600">
        <div />
        <div className="rounded-lg bg-canvas px-2 py-2 text-center font-semibold text-ink">Mon</div>
        <div className="rounded-lg bg-canvas px-2 py-2 text-center font-semibold text-ink">Wed</div>
        <div className="rounded-lg bg-canvas px-2 py-2 text-center font-semibold text-ink">Sat</div>

        <div className="flex items-center text-slate-500">18:00</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-100 px-2 py-3 text-center font-semibold text-emerald-900">2 free</div>
        <div className="rounded-lg border border-emerald-300 bg-emerald-300 px-2 py-3 text-center font-semibold text-emerald-950">4 free</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-100 px-2 py-3 text-center font-semibold text-emerald-900">2 free</div>

        <div className="flex items-center text-slate-500">18:30</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-3 text-center font-semibold text-slate-500">1 free</div>
        <div className="rounded-lg border border-emerald-400 bg-emerald-500 px-2 py-3 text-center font-semibold text-white">5 free</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-100 px-2 py-3 text-center font-semibold text-emerald-900">3 free</div>

        <div className="flex items-center text-slate-500">19:00</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-100 px-2 py-3 text-center font-semibold text-emerald-900">2 free</div>
        <div className="rounded-lg border border-emerald-300 bg-emerald-300 px-2 py-3 text-center font-semibold text-emerald-950">4 free</div>
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-3 text-center font-semibold text-slate-500">1 free</div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs text-slate-600">
        <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1">
          <span className="h-3 w-3 rounded-sm bg-emerald-100" />
          Lighter = fewer people
        </span>
        <span className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1">
          <span className="h-3 w-3 rounded-sm bg-emerald-500" />
          Darker = more people
        </span>
      </div>
    </div>
  );
}

export function WhyWhenWeMeetPage() {
  usePageMetadata({
    title: 'Why WhenWeMeet | Group scheduling without the friction',
    description: 'A lightweight scheduling poll for groups. Send one link, collect replies on one grid, and choose from the strongest overlap.',
    path: '/why-whenwemeet',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-white text-ink">
      <SimpleNav />

      <div className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
        <section className="grid gap-8 border-b border-slate-200 pb-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)] lg:items-center">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Why WhenWeMeet</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {TRUST_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="rounded-full border border-slate-300 bg-canvas px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-700"
                >
                  {chip}
                </span>
              ))}
            </div>
            <h1 className="mt-3 text-[42px] font-semibold leading-[0.98] tracking-[-0.04em] text-ink sm:text-[56px] lg:text-[68px]">
              The fastest way to find a group time
            </h1>
            <p className="mt-4 max-w-[34rem] text-[17px] leading-7 text-slate-700 sm:text-[19px]">
              A lightweight scheduling poll for groups. Send one link, collect replies on one grid, and choose from the strongest overlap.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link
                to="/"
                className="inline-flex h-12 items-center justify-center rounded-xl bg-accent px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
              >
                Create event
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
              >
                See how it works
              </a>
            </div>
          </div>

          <div className="rounded-[28px] border border-slate-200 bg-canvas/50 p-4 shadow-[0_18px_40px_rgba(20,32,25,0.06)] sm:p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Why it feels lighter</p>
            <div className="mt-4 grid gap-3">
              {WHY_POINTS.map((point, index) => (
                <div key={point.label} className="rounded-2xl border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-3">
                    <p className="text-base font-semibold text-ink">{point.label}</p>
                    <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400">0{index + 1}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">{point.title}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="how-it-works" className="grid gap-5">
          <div className="max-w-2xl">
            <h2 className="text-[30px] font-semibold leading-tight text-ink sm:text-[38px]">How it works</h2>
            <p className="mt-2 text-base leading-7 text-slate-700">
              Set the options once, send one link, and compare replies on one grid.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {HOW_STEPS.map((step) => (
              <div key={step.label} className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-sm font-semibold uppercase tracking-[0.12em] text-slate-500">{step.label}</p>
                <p className="mt-3 text-xl font-semibold text-ink">{step.title}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-5 border-t border-slate-200 pt-12 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)] lg:items-start">
          <div className="max-w-lg">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Product proof</p>
            <h2 className="mt-3 text-[30px] font-semibold leading-tight text-ink sm:text-[38px]">A clear answer, not just a grid</h2>
            <p className="mt-3 text-base leading-7 text-slate-700">
              People vote in their own timezone. Darker slots show stronger overlap. The organizer can spot the best option without decoding a wall of responses.
            </p>
          </div>
          <ProofGrid />
        </section>

        <section className="rounded-[28px] bg-ink px-5 py-8 text-white sm:px-8 sm:py-10">
          <h2 className="max-w-2xl text-[32px] font-semibold leading-[1.02] tracking-[-0.03em] sm:text-[42px]">
            Create the event. Send the link.
          </h2>
          <p className="mt-3 max-w-xl text-base leading-7 text-white/80">
            Let the group reply on one page, then choose from the overlap.
          </p>
          <div className="mt-6">
            <Link
              to="/"
              className="inline-flex h-12 items-center justify-center rounded-xl bg-white px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
            >
              Create event
            </Link>
          </div>
        </section>

        <FooterMetaLinks className="pb-4" />
      </div>
    </main>
  );
}
