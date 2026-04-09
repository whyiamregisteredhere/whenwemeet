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
    body: 'Most polls are opened from chat, but not all tools feel easy on small screens.'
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
    body: 'Set up the poll quickly without overhead.'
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
    label: 'Create',
    body: 'Set times in seconds',
    fragment: (
      <div className="mt-3 rounded-[18px] border border-slate-200 bg-white p-3">
        <div className="rounded-2xl border border-slate-200 bg-canvas px-3 py-2.5 text-sm font-semibold text-ink">Client kickoff</div>
        <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-600">
          <span className="rounded-full bg-accent px-3 py-1.5 text-white">One-time</span>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">Toronto</span>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5">30 min</span>
        </div>
      </div>
    )
  },
  {
    label: 'Share',
    body: 'Send one link',
    fragment: (
      <div className="mt-3 rounded-[18px] border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-canvas px-3 py-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Vote in local time</p>
            <p className="mt-1 text-sm font-semibold text-ink">America/Toronto</p>
          </div>
          <span className="rounded-full bg-soft/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">
            No signup
          </span>
        </div>
      </div>
    )
  },
  {
    label: 'Decide',
    body: 'See the best time clearly',
    fragment: (
      <div className="mt-3 rounded-[18px] border border-slate-200 bg-white p-3">
        <div className="rounded-2xl border border-slate-200 bg-canvas p-3">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Final answer</p>
          <p className="mt-2 text-base font-semibold leading-tight text-ink sm:text-lg">Mon Jan 5 · 08:00–08:30</p>
          <div className="mt-3 flex flex-wrap gap-2 text-[11px] font-semibold uppercase tracking-[0.08em]">
            <span className="rounded-full bg-accent px-3 py-1.5 text-white">Share</span>
            <span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-ink">Calendar</span>
          </div>
        </div>
      </div>
    )
  }
] as const;

function SiteHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <Link
          to="/why-whenwemeet"
          className="inline-flex items-center gap-3 text-[14px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
        >
          <span className="inline-flex h-3.5 w-3.5 rounded-full bg-accent shadow-[0_0_0_6px_rgba(15,118,110,0.14)]" />
          whenwemeet.io
        </Link>
        <nav className="hidden items-center gap-6 text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-500 md:flex">
          <a href="#why-simple" className="no-underline transition hover:text-ink">
            Why it works
          </a>
          <a href="#how-it-works" className="no-underline transition hover:text-ink">
            How it works
          </a>
        </nav>
        <Link
          to="/"
          className="inline-flex h-11 items-center justify-center rounded-2xl bg-accent px-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
        >
          Create an event
        </Link>
      </div>
    </header>
  );
}

function SectionTitle({ title, body }: { title: string; body?: string }) {
  return (
    <div className="max-w-[760px]">
      <h2 className="font-display text-[30px] leading-[0.96] tracking-[-0.04em] text-ink sm:text-[42px]">{title}</h2>
      {body ? <p className="mt-4 max-w-[700px] text-[15px] leading-7 text-slate-600 sm:text-[17px] sm:leading-8">{body}</p> : null}
    </div>
  );
}

function HeroProofStrip() {
  return (
    <div className="rounded-[30px] border border-slate-200 bg-[#fbfcfa] p-5 shadow-[0_18px_40px_rgba(20,32,25,0.05)] sm:p-6 lg:p-7">
      <div className="border-b border-slate-200 pb-4">
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">Product proof</p>
        <h3 className="mt-2 text-[24px] font-semibold leading-tight text-ink sm:text-[30px]">Create → Share → Decide</h3>
      </div>

      <div className="mt-5 grid gap-4">
        {PROOF_STEPS.map((step, index) => (
          <article key={step.label} className="grid gap-3 rounded-[22px] border border-slate-200 bg-white p-4 sm:grid-cols-[60px_minmax(0,1fr)] sm:gap-4">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-canvas text-sm font-semibold text-accent">
              {String(index + 1).padStart(2, '0')}
            </div>
            <div>
              <h4 className="text-[21px] font-semibold leading-tight text-ink">{step.label}</h4>
              <p className="mt-2 text-sm leading-7 text-slate-600">{step.body}</p>
              {step.fragment}
            </div>
          </article>
        ))}
      </div>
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
    <main className="min-h-screen bg-canvas font-body text-ink">
      <SiteHeader />

      <div className="mx-auto max-w-[1160px] space-y-14 px-4 py-8 sm:px-6 lg:px-8 lg:space-y-20 lg:py-12">
        <section className="grid gap-8 rounded-[32px] border border-slate-200 bg-white px-6 py-7 shadow-[0_20px_50px_rgba(20,32,25,0.06)] lg:grid-cols-[minmax(0,0.94fr)_minmax(380px,0.92fr)] lg:items-start sm:px-8 sm:py-9 lg:px-10 lg:py-10">
          <div className="lg:pt-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">WHY WHENWEMEET</p>
            <h1 className="mt-4 max-w-[12ch] font-display text-[38px] leading-[0.92] tracking-[-0.055em] text-ink sm:text-[56px] lg:text-[68px]">
              The simplest modern way to coordinate a group fast
            </h1>
            <p className="mt-4 max-w-[32rem] text-[18px] leading-8 text-slate-700">
              Simple enough to start instantly. Strong enough to finish clearly.
            </p>
            <p className="mt-6 max-w-[34rem] text-[20px] font-medium leading-8 text-ink sm:text-[22px] sm:leading-9">
              Stop chasing people in chat to find a time.
            </p>
            <p className="mt-4 max-w-[38rem] text-[15px] leading-7 text-slate-600 sm:text-[17px] sm:leading-8">
              Create a poll, share one link, and get to a clear answer fast — on any device, in every timezone.
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Link
                to="/"
                className="inline-flex h-14 items-center justify-center rounded-[18px] bg-accent px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-white no-underline"
              >
                Create an event
              </Link>
              <a
                href="#how-it-works"
                className="inline-flex h-14 items-center justify-center rounded-[18px] border border-slate-300 px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-ink no-underline transition hover:bg-soft/40"
              >
                See how it works
              </a>
            </div>
            <div className="mt-6 flex flex-wrap gap-2.5">
              {TRUST_CHIPS.map((chip) => (
                <span
                  key={chip}
                  className="inline-flex rounded-full border border-emerald-100 bg-soft/45 px-3 py-2 text-[12px] font-medium text-slate-700"
                >
                  {chip}
                </span>
              ))}
            </div>
          </div>

          <HeroProofStrip />
        </section>

        <section id="why-simple" className="grid gap-8 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
          <SectionTitle title="Why group scheduling still needs a simple tool" body="Not every plan belongs in a calendar." />
          <div className="max-w-[720px]">
            <p className="text-[15px] leading-7 text-slate-600 sm:text-[17px] sm:leading-8">
              Most group plans are too casual for scheduling software and too messy for chat. When you just need to find a time that works, the fastest tool is still a shared availability view.
            </p>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {GRID_REASONS.map((reason) => (
                <div key={reason} className="rounded-[20px] border border-slate-200 bg-white px-4 py-4 text-sm font-medium text-ink shadow-[0_10px_24px_rgba(20,32,25,0.04)]">
                  {reason}
                </div>
              ))}
            </div>
            <p className="mt-6 text-[15px] font-medium leading-7 text-ink sm:text-[17px]">
              A shared availability view is still the fastest way to get to an answer.
            </p>
          </div>
        </section>

        <section className="rounded-[30px] border border-slate-200 bg-white px-6 py-8 shadow-[0_16px_40px_rgba(20,32,25,0.05)] sm:px-8 sm:py-10">
          <SectionTitle
            title="The idea is simple. The experience often isn’t."
            body="The grid works. The friction around it is what slows people down."
          />
          <div className="mt-8 grid gap-6 lg:grid-cols-3">
            {FRICTION_BLOCKS.map((block, index) => (
              <article key={block.title} className={`px-1 pt-5 ${index === 1 ? 'border-t-2 border-accent' : 'border-t border-slate-200'}`}>
                <h3 className="text-[24px] font-semibold leading-tight text-ink">{block.title}</h3>
                <p className="mt-3 max-w-[26rem] text-sm leading-7 text-slate-600">{block.body}</p>
              </article>
            ))}
          </div>
          <p className="mt-8 text-[15px] font-medium leading-7 text-ink sm:text-[17px]">
            Simple to start shouldn’t mean unclear at the end.
          </p>
        </section>

        <section className="grid gap-5 lg:grid-cols-2 lg:items-stretch">
          <div className="rounded-[30px] border border-slate-200 bg-white px-6 py-7 shadow-[0_16px_40px_rgba(20,32,25,0.05)] sm:px-8 sm:py-8 lg:col-span-2">
            <SectionTitle title="What we kept. What we fixed." />
            <p className="mt-4 max-w-[44rem] text-[17px] leading-8 text-ink">
              We kept the speed that makes grid scheduling useful. We fixed the parts that make it frustrating in real use.
            </p>
            <div className="mt-8 grid gap-5 lg:grid-cols-2 lg:items-stretch">
              <div className="rounded-[24px] border border-slate-200 bg-canvas px-5 py-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">We kept</p>
              <ul className="mt-4 grid gap-3 text-sm text-ink">
                {PRODUCT_PHILOSOPHY.kept.map((item) => (
                  <li key={item} className="border-b border-slate-200 pb-3 font-medium last:border-b-0 last:pb-0">
                    {item}
                  </li>
                ))}
              </ul>
              </div>
              <div className="rounded-[24px] border border-emerald-200 bg-soft/45 px-5 py-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">We fixed</p>
              <ul className="mt-4 grid gap-3 text-sm text-ink">
                {PRODUCT_PHILOSOPHY.fixed.map((item) => (
                  <li key={item} className="border-b border-slate-200 pb-3 font-medium last:border-b-0 last:pb-0">
                    {item}
                  </li>
                ))}
              </ul>
              </div>
            </div>
          </div>
        </section>

        <section id="how-it-works" className="space-y-8">
          <SectionTitle title="Group scheduling should feel this simple" />
          <div className="grid gap-8 lg:grid-cols-3 lg:gap-10">
            {HOW_IT_WORKS.map((item) => (
              <article key={item.step} className="relative pl-16 lg:pl-0 lg:pt-6">
                <div className="absolute left-0 top-0 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-sm font-semibold text-accent shadow-[0_10px_24px_rgba(20,32,25,0.08)] lg:static lg:mb-5">
                  {item.step}
                </div>
                <div className="absolute left-[23px] top-12 h-[calc(100%-3rem)] w-px bg-slate-200 lg:hidden" />
                <div className="border-t border-slate-200 pt-4 lg:pt-5">
                  <h3 className="text-[24px] font-semibold leading-tight text-ink">{item.title}</h3>
                  <p className="mt-3 max-w-[24rem] text-sm leading-7 text-slate-600">{item.body}</p>
                </div>
              </article>
            ))}
          </div>
          <p className="text-[15px] leading-7 text-slate-600 sm:text-[16px]">
            Simple for the first action. Useful all the way to the final answer.
          </p>
        </section>

        <section className="grid gap-8 lg:grid-cols-[minmax(0,0.78fr)_minmax(0,1.22fr)] lg:items-start">
          <SectionTitle title="Why groups choose WhenWeMeet" />
          <div className="grid gap-4 sm:grid-cols-2">
            {VALUE_BLOCKS.map((block, index) => (
              <article
                key={block.title}
                className={`pt-5 ${index === 0 ? 'border-t-2 border-accent' : 'border-t border-slate-200'}`}
              >
                <h3 className="text-[22px] font-semibold leading-tight text-ink">{block.title}</h3>
                <p className="mt-3 text-sm leading-7 text-slate-600">{block.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="comparison" className="rounded-[30px] border border-slate-200 bg-white px-6 py-8 shadow-[0_16px_40px_rgba(20,32,25,0.05)] sm:px-8 sm:py-9">
          <SectionTitle title="A simpler upgrade from older scheduling tools" />
          <div className="mt-6 grid gap-3">
            {COMPARISON_ROWS.map((row) => (
              <div
                key={row.label}
                className="grid gap-3 rounded-[22px] border border-slate-200 bg-canvas px-4 py-4 sm:grid-cols-[110px_minmax(0,1fr)_minmax(0,1fr)] sm:items-center"
              >
                <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">{row.label}</p>
                <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Older tools</p>
                  <p className="mt-1 text-sm text-slate-600">{row.before}</p>
                </div>
                <div className="rounded-2xl border border-emerald-200 bg-soft/45 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-accent">WhenWeMeet</p>
                  <p className="mt-1 text-sm font-semibold text-ink">{row.after}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-[30px] bg-ink px-6 py-8 text-white shadow-[0_18px_40px_rgba(20,32,25,0.14)] sm:px-8 sm:py-10">
          <div className="max-w-[760px]">
            <h2 className="font-display text-[34px] leading-[0.95] tracking-[-0.04em] sm:text-[48px]">
              Create the poll. Share the link. Get the answer.
            </h2>
            <p className="mt-4 max-w-[36rem] text-[15px] leading-7 text-white/80 sm:text-[17px] sm:leading-8">
              No signup. Fast setup. A faster way to get your group to a decision.
            </p>
          </div>
          <div className="mt-6">
            <Link
              to="/"
              className="inline-flex h-14 items-center justify-center rounded-[18px] bg-white px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-ink no-underline"
            >
              Create an event
            </Link>
          </div>
          <p className="mt-4 text-[13px] leading-6 text-white/70">No signup required • Works on any device • Fast to create</p>
        </section>
      </div>
    </main>
  );
}
