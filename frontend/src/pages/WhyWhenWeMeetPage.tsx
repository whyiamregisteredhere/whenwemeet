import { Link } from 'react-router-dom';

import { usePageMetadata } from '../lib/metadata';

const TRUST_CHIPS = ['No signup required', 'Takes under 30 seconds', 'Works on phones', 'Timezone-aware'] as const;

const GRID_REASONS = [
  'Too casual for scheduling software',
  'Too messy in group chat',
  'Too slow with back-and-forth messages'
] as const;

const FRICTION_BLOCKS = [
  {
    title: 'Phone use should not feel like compromise',
    body: 'Most group plans start in chat, but not all tools feel easy on small screens.'
  },
  {
    title: 'Timezone confusion creates avoidable mistakes',
    body: 'People shouldn’t have to translate times just to respond.'
  },
  {
    title: 'A full grid is not the same as a decision',
    body: 'Someone still has to figure out the best option and move the group forward.'
  }
] as const;

const PRODUCT_PHILOSOPHY = {
  kept: ['fast setup', 'no registration', 'simple link sharing', 'visual availability marking'],
  fixed: ['mobile-first interaction', 'local-time voting', 'optional privacy controls', 'clearer final-answer flow']
} as const;

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Create in seconds',
    body: 'Set up the event quickly without overhead.'
  },
  {
    step: '02',
    title: 'Share one link',
    body: 'Participants respond without creating accounts.'
  },
  {
    step: '03',
    title: 'Decide with clarity',
    body: 'See the strongest overlap and move to a final answer faster.'
  }
] as const;

const VALUE_BLOCKS = [
  {
    title: 'Faster start',
    body: 'Create and share in seconds.'
  },
  {
    title: 'Better on mobile',
    body: 'More people respond when it works well on phones.'
  },
  {
    title: 'Timezone-safe',
    body: 'Participants respond in local time, reducing mistakes.'
  },
  {
    title: 'Clearer finish',
    body: 'Better signal for choosing and sharing the final time.'
  }
] as const;

const COMPARISON_ROWS = [
  {
    label: 'Start',
    before: 'simple but rough',
    after: 'simple and fast'
  },
  {
    label: 'Mobile',
    before: 'awkward',
    after: 'built for phones'
  },
  {
    label: 'Timezones',
    before: 'manual',
    after: 'local-time friendly'
  },
  {
    label: 'Finish',
    before: 'manual interpretation',
    after: 'clearer path to result'
  }
] as const;

const PROOF_STEPS = [
  {
    title: 'Create',
    body: 'Set times in seconds'
  },
  {
    title: 'Share',
    body: 'Send one link'
  },
  {
    title: 'Decide',
    body: 'See the best time clearly'
  }
] as const;

function SimpleNav() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-10">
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
            Create an event
          </Link>
        </div>
      </div>
    </header>
  );
}

function SectionHeader({ title, body }: { title: string; body?: string }) {
  return (
    <div className="max-w-3xl">
      <h2 className="text-[30px] font-semibold leading-tight text-ink sm:text-[36px]">{title}</h2>
      {body ? <p className="mt-3 text-[16px] leading-7 text-slate-600 sm:text-[17px]">{body}</p> : null}
    </div>
  );
}

export function WhyWhenWeMeetPage() {
  usePageMetadata({
    title: 'Why WhenWeMeet | The simplest modern way to coordinate a group fast',
    description:
      'Simple enough to start instantly. Strong enough to finish clearly. Create an event, share one link, and get to a final answer faster.',
    path: '/why-whenwemeet',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-white text-ink">
      <SimpleNav />

      <div className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-12 sm:px-6 lg:px-10">
        <section className="grid gap-12 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-start">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.24em] text-slate-500">WHY WHENWEMEET</p>
            <h1 className="mt-4 text-[42px] font-semibold leading-[1.05] text-ink sm:text-[60px]">
              The simplest modern way to coordinate a group fast
            </h1>
            <p className="mt-4 text-[20px] leading-7 text-slate-700 sm:text-[22px]">
              Simple enough to start instantly. Strong enough to finish clearly.
            </p>
            <p className="mt-6 text-[21px] font-semibold leading-7 text-ink sm:text-[24px]">
              Stop chasing people in chat to find a time.
            </p>
            <p className="mt-3 text-[16px] leading-7 text-slate-600 sm:text-[17px]">
              Create an event, share one link, and get to a clear answer fast — on any device, in every timezone.
            </p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link
                to="/"
                className="inline-flex h-12 items-center justify-center rounded-xl bg-accent px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
              >
                Create an event
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
              >
                See how it works
              </a>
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

          <aside className="rounded-2xl border border-slate-200 bg-white p-6">
            <h2 className="text-[12px] font-semibold uppercase tracking-[0.16em] text-slate-500">Create → Share → Decide</h2>
            <div className="mt-5 grid gap-4">
              {PROOF_STEPS.map((step, index) => (
                <div key={step.title} className="flex items-start gap-4 border-t border-slate-100 pt-4 first:border-t-0 first:pt-0">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-xs font-semibold text-slate-500">
                    0{index + 1}
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-ink">{step.title}</h3>
                    <p className="mt-1 text-sm text-slate-600">{step.body}</p>
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </section>

        <section className="border-t border-slate-200 pt-12">
          <SectionHeader title="Why group scheduling still needs a simple tool" body="Not every plan belongs in a calendar." />
          <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,0.7fr)_minmax(0,1.3fr)]">
            <p className="text-[16px] leading-7 text-slate-600 sm:text-[17px]">
              Most group plans are too casual for scheduling software and too messy for chat. When you just need to find a time that works, the fastest tool is still a shared availability view.
            </p>
            <div>
              <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
                {GRID_REASONS.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
              <p className="mt-4 text-[16px] font-semibold text-ink">
                A shared availability view is still the fastest way to get to an answer.
              </p>
            </div>
          </div>
        </section>

        <section className="border-t border-slate-200 pt-12">
          <SectionHeader
            title="The idea is simple. The experience often isn’t."
            body="The grid works. The friction around it is what slows people down."
          />
          <div className="mt-6 grid gap-8 lg:grid-cols-3">
            {FRICTION_BLOCKS.map((block) => (
              <article key={block.title} className="border-t border-slate-200 pt-4">
                <h3 className="text-[18px] font-semibold text-ink">{block.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{block.body}</p>
              </article>
            ))}
          </div>
          <p className="mt-4 text-[16px] font-semibold text-ink">Simple to start shouldn’t mean unclear at the end.</p>
        </section>

        <section className="border-t border-slate-200 pt-12">
          <SectionHeader title="What we kept. What we fixed." />
          <p className="mt-3 max-w-2xl text-[15px] text-slate-600">
            We kept the speed that makes grid scheduling useful. We fixed the parts that make it frustrating in real use.
          </p>
          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">We kept</p>
              <ul className="mt-3 grid gap-2 text-sm text-ink">
                {PRODUCT_PHILOSOPHY.kept.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-6">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">We fixed</p>
              <ul className="mt-3 grid gap-2 text-sm text-ink">
                {PRODUCT_PHILOSOPHY.fixed.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="border-t border-slate-200 pt-12">
          <SectionHeader title="Group scheduling should feel this simple" />
          <div className="mt-6 grid gap-6 lg:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <article key={item.step} className="border-t border-slate-200 pt-4">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{item.step}</p>
                <h3 className="mt-2 text-[18px] font-semibold text-ink">{item.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{item.body}</p>
              </article>
            ))}
          </div>
          <p className="mt-4 text-[14px] text-slate-600">Simple for the first action. Useful all the way to the final answer.</p>
        </section>

        <section className="border-t border-slate-200 pt-12">
          <SectionHeader title="Why groups choose WhenWeMeet" />
          <div className="mt-6 grid gap-6 sm:grid-cols-2">
            {VALUE_BLOCKS.map((block) => (
              <article key={block.title} className="border-t border-slate-200 pt-4">
                <h3 className="text-[18px] font-semibold text-ink">{block.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{block.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="comparison" className="border-t border-slate-200 pt-12">
          <SectionHeader title="A simpler upgrade from older scheduling tools" />
          <div className="mt-5 grid gap-5">
            {COMPARISON_ROWS.map((row) => (
              <div key={row.label} className="grid gap-3 border-t border-slate-200 pt-4 sm:grid-cols-[100px_minmax(0,1fr)_minmax(0,1fr)]">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-500">{row.label}</p>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">Older tools</p>
                  <p className="mt-1 text-sm text-slate-600">{row.before}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-slate-400">WhenWeMeet</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{row.after}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="border-t border-slate-200 pt-12">
          <div className="rounded-2xl bg-accent px-6 py-8 text-white">
            <h2 className="text-[30px] font-semibold leading-tight">Create the event. Share the link. Get the answer.</h2>
            <p className="mt-2 text-[15px] text-white/90">No signup. Fast setup. A faster way to get your group to a decision.</p>
            <div className="mt-5">
              <Link
                to="/"
                className="inline-flex h-12 items-center justify-center rounded-xl bg-white px-6 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
              >
                Create an event
              </Link>
            </div>
            <p className="mt-3 text-xs text-white/80">No signup required • Works on any device • Fast to create</p>
          </div>
        </section>
      </div>
    </main>
  );
}
