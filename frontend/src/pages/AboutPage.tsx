import { useState } from 'react';
import { Link } from 'react-router-dom';

import { FeedbackDialog } from '../components/FeedbackDialog';
import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { usePageMetadata } from '../lib/metadata';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Create',
    body: 'Pick the timezone, choose the duration, and mark the times that could work.'
  },
  {
    step: '02',
    title: 'Share',
    body: 'Send one link into the existing chat. People vote on their phone without signing up.'
  },
  {
    step: '03',
    title: 'Finalize',
    body: 'Lock the best overlap and send one clear final answer back to the group.'
  }
] as const;

const TRUST_POINTS = [
  'No signup required',
  'Votes save automatically',
  'Times shown in local timezone',
  'Organizer has a restore link'
] as const;

const COMPARISON_ROWS = [
  {
    label: 'Group chat chaos',
    old: 'People reply in different formats and the organizer still has to turn the thread into one decision.',
    next: 'One shared poll replaces the thread and keeps every reply in the same place.'
  },
  {
    label: 'Timezone mistakes',
    old: 'People convert times manually, guess from screenshots, or miss the right slot completely.',
    next: 'Participants vote in local time by default.'
  },
  {
    label: 'No clear finish',
    old: 'After the votes come in, the organizer still has to explain the decision in another message.',
    next: 'Lock the final time and reshare one clear answer with calendar-ready actions.'
  }
] as const;

const CREATE_PROOF_ROWS = [
  ['09:00', [true, false, true, false]],
  ['10:00', [true, true, false, false]],
  ['11:00', [false, true, true, false]]
] as const;

const PARTICIPANT_PROOF_ROWS = [
  ['08:00', 'Works', 'bg-emerald-500'],
  ['08:30', 'If needed', 'bg-amber-400'],
  ['09:00', "Can’t make", 'bg-slate-300']
] as const;

function PromoHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1180px] items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
        <Link
          to="/about"
          className="inline-flex items-center gap-3 text-[14px] font-semibold uppercase tracking-[0.08em] text-ink no-underline"
        >
          <span className="inline-flex h-3.5 w-3.5 rounded-full bg-accent shadow-[0_0_0_6px_rgba(15,118,110,0.14)]" />
          whenwemeet.io
        </Link>
        <nav className="hidden items-center gap-6 text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-500 lg:flex">
          <a href="#switch" className="no-underline transition hover:text-ink">
            Why switch
          </a>
          <a href="#workflow" className="no-underline transition hover:text-ink">
            How it works
          </a>
        </nav>
        <Link
          to="/"
          className="inline-flex h-11 items-center justify-center rounded-2xl bg-accent px-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
        >
          Create a poll
        </Link>
      </div>
    </header>
  );
}

function Surface({
  eyebrow,
  title,
  children
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[28px] border border-slate-200 bg-white px-6 py-6 shadow-[0_18px_40px_rgba(20,32,25,0.05)] sm:px-8 sm:py-8">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">{eyebrow}</p>
      <h2 className="mt-3 font-display text-[34px] leading-[0.95] tracking-[-0.04em] text-ink sm:text-[46px]">{title}</h2>
      <div className="mt-6">{children}</div>
    </section>
  );
}

function HeroProof() {
  return (
    <div id="proof" className="rounded-[28px] border border-slate-200 bg-[#fbfcfa] p-5 shadow-[0_18px_36px_rgba(20,32,25,0.05)] lg:p-5">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Product flow</p>
          <h3 className="mt-2 text-[22px] font-semibold leading-tight text-ink sm:text-[26px]">Create, collect votes, then send one answer.</h3>
        </div>
        <span className="hidden rounded-full bg-soft/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-accent sm:inline-flex">
          No signup
        </span>
      </div>

      <div className="mt-5 grid gap-3">
        <article className="rounded-[22px] border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Create in one screen</p>
              <h4 className="mt-2 text-[20px] font-semibold leading-tight text-ink">Set the poll up fast</h4>
            </div>
            <span className="rounded-full bg-soft/60 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-600">One-time</span>
          </div>
          <div className="mt-4 rounded-[18px] border border-slate-200 bg-canvas p-3">
            <div className="rounded-2xl border border-slate-200 bg-white px-3 py-3 text-sm font-semibold text-ink">Client kickoff</div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs font-semibold">
              <span className="rounded-xl bg-accent px-3 py-2 text-center text-white">30 min</span>
              <span className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-slate-700">Toronto</span>
              <span className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-slate-700">Mon</span>
            </div>
            <div className="mt-3 rounded-[16px] border border-slate-200 bg-white p-3">
              <div className="grid grid-cols-[52px_repeat(4,minmax(0,1fr))] gap-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                <span />
                <span className="text-center">Mon</span>
                <span className="text-center">Tue</span>
                <span className="text-center">Wed</span>
                <span className="text-center">Thu</span>
              </div>
              <div className="mt-2 grid gap-2">
                {CREATE_PROOF_ROWS.map(([label, cells]) => (
                  <div key={label} className="grid grid-cols-[52px_repeat(4,minmax(0,1fr))] gap-2">
                    <span className="flex items-center text-xs font-semibold text-slate-500">{label}</span>
                    {cells.map((selected, index) => (
                      <span
                        key={`${label}-${index}`}
                        className={`h-8 rounded-lg border ${selected ? 'border-accent bg-accent/12' : 'border-slate-200 bg-white'}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </article>

        <div className="grid gap-3 xl:grid-cols-2">
          <article className="rounded-[22px] border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Vote on phone</p>
            <h4 className="mt-2 text-[20px] font-semibold leading-tight text-ink">Participants see local time first</h4>
            <div className="mt-4 rounded-[18px] border border-slate-200 bg-canvas p-3">
              <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500">
                <span className="rounded-full bg-soft/70 px-2.5 py-1 text-accent">Voting open</span>
                <span>Live updates</span>
              </div>
              <div className="mt-3 rounded-2xl border border-slate-200 bg-white px-3 py-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Your timezone</p>
                <p className="mt-2 text-base font-semibold text-ink">America/Toronto</p>
              </div>
              <div className="mt-3 grid gap-2">
                {PARTICIPANT_PROOF_ROWS.map(([time, label, tone]) => (
                  <div key={time} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-3 py-3">
                    <div>
                      <p className="text-base font-semibold text-ink">{time}</p>
                      <p className="text-sm text-slate-500">{label}</p>
                    </div>
                    <span className={`h-3.5 w-3.5 rounded-full ${tone}`} />
                  </div>
                ))}
              </div>
            </div>
          </article>

          <article className="rounded-[22px] border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">Share final answer</p>
            <h4 className="mt-2 text-[20px] font-semibold leading-tight text-ink">The result is ready to resend</h4>
            <div className="mt-4 rounded-[18px] border border-slate-200 bg-canvas p-3">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-500">Locked time</p>
                    <p className="mt-2 text-[20px] font-semibold leading-tight text-ink">Mon Jan 5</p>
                    <p className="text-base font-semibold text-accent">08:00–08:30</p>
                  </div>
                  <span className="rounded-full bg-soft/70 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent">Ready</span>
                </div>
                <p className="mt-3 text-sm leading-6 text-slate-600">Share the chosen time back to the group, then add it to calendar.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <span className="rounded-full bg-accent px-3 py-2 text-xs font-semibold text-white">Share final answer</span>
                  <span className="rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-ink">Add to calendar</span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}

function MobileHeroProofStrip() {
  return (
    <div className="mt-5 rounded-[22px] border border-slate-200 bg-[#fbfcfa] p-4 lg:hidden">
      <div className="grid gap-2">
        {[
          ['Create', 'Set it up in one screen'],
          ['Vote', 'Participants vote in local time'],
          ['Finalize', 'Send one clear final answer']
        ].map(([step, title]) => (
          <div key={step} className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-accent">{step}</p>
              <p className="mt-1 text-sm font-semibold text-ink">{title}</p>
            </div>
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function AboutPage() {
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);

  usePageMetadata({
    title: 'Create one poll, let everyone vote in local time | whenwemeet.io',
    description:
      'Create one poll, let everyone vote in local time, and send one clear final answer. Faster than group chat, easier than Doodle, and cleaner than When2Meet.',
    path: '/about',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-canvas font-body text-ink">
      <PromoHeader />

      <div className="mx-auto max-w-[1180px] space-y-8 px-4 py-8 sm:px-6 lg:px-8 lg:py-12">
        <section className="grid gap-6 rounded-[30px] border border-slate-200 bg-white px-6 py-7 shadow-[0_20px_50px_rgba(20,32,25,0.06)] lg:grid-cols-[minmax(0,0.95fr)_minmax(420px,0.95fr)] lg:items-start sm:px-8 sm:py-9">
          <div className="lg:pt-3">
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-accent">No-signup group scheduling</p>
            <h1 className="mt-4 max-w-[10ch] font-display text-[34px] leading-[0.94] tracking-[-0.05em] text-ink sm:text-[54px] lg:text-[62px]">
              One poll. Local-time votes. One clear final answer.
            </h1>
            <p className="mt-4 max-w-[32rem] text-[15px] leading-7 text-slate-700 sm:mt-5 sm:text-[18px] sm:leading-8">
              Busy teams stop chasing availability in chat and get to one answer fast, without signup friction for voters.
            </p>
            <div className="mt-7 hidden flex-wrap gap-4 sm:flex">
              <Link
                to="/"
                className="inline-flex h-14 items-center justify-center rounded-[18px] bg-accent px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-white no-underline"
              >
                Create a poll
              </Link>
              <a
                href="#proof"
                className="inline-flex h-14 items-center justify-center rounded-[18px] border border-slate-300 px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-ink no-underline transition hover:bg-soft/40"
              >
                See a live example
              </a>
            </div>
            <div className="mt-7 grid gap-3 sm:hidden">
              <Link
                to="/"
                className="inline-flex h-14 items-center justify-center rounded-[18px] bg-accent px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-white no-underline"
              >
                Create a poll
              </Link>
              <MobileHeroProofStrip />
            </div>
            
            <p className="mt-6 max-w-[34rem] text-sm leading-7 text-slate-600">No signup required. Votes save automatically. Times are shown in local timezone, and the organizer can always restore access.</p>
          </div>
          <HeroProof />
        </section>

        <Surface eyebrow="Why people switch" title="Faster than group chat. Easier than Doodle. Cleaner than When2Meet.">
          <div id="switch" className="grid gap-4">
            {COMPARISON_ROWS.map((row) => (
              <div
                key={row.label}
                className="grid gap-4 rounded-[22px] border border-slate-200 bg-soft/40 px-4 py-4 lg:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)] lg:items-start"
              >
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Problem</p>
                  <p className="mt-2 text-sm font-semibold text-ink">{row.label}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">Other options</p>
                  <p className="mt-2 text-sm leading-7 text-slate-700">{row.old}</p>
                </div>
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-accent">whenwemeet.io</p>
                  <p className="mt-2 text-sm leading-7 text-ink">{row.next}</p>
                </div>
              </div>
            ))}
          </div>
        </Surface>

        <Surface eyebrow="How it works" title="Create it in 30 seconds. Share one link. Get one answer.">
          <div id="workflow" className="grid gap-4 lg:grid-cols-3">
            {WORKFLOW_STEPS.map((item) => (
              <article key={item.step} className="rounded-[22px] border border-slate-200 bg-soft/40 px-5 py-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-accent">{item.step}</p>
                <h3 className="mt-3 text-[24px] font-semibold text-ink">{item.title}</h3>
                <p className="mt-3 text-sm leading-7 text-slate-700">{item.body}</p>
              </article>
            ))}
          </div>
        </Surface>

        <section className="rounded-[28px] border border-slate-200 bg-white px-6 py-7 shadow-[0_16px_40px_rgba(20,32,25,0.05)] sm:px-8 sm:py-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Next step</p>
          <div className="mt-3 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-2xl">
              <h2 className="font-display text-[34px] leading-[0.95] tracking-[-0.04em] text-ink sm:text-[48px]">
                Create the poll. End the thread. Send the answer.
              </h2>
              <p className="mt-4 text-[15px] leading-8 text-slate-600">
                The fastest no-login way for a group to propose times, vote in local time, and leave with one shareable final answer.
              </p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link
                to="/"
                className="inline-flex h-12 items-center justify-center rounded-[18px] bg-accent px-6 text-sm font-semibold uppercase tracking-[0.04em] text-white no-underline"
              >
                Create a poll
              </Link>
              <Link
                to="/alternatives/when2meet"
                className="inline-flex h-12 items-center justify-center rounded-[18px] border border-slate-300 px-6 text-sm font-semibold uppercase tracking-[0.04em] text-ink no-underline"
              >
                Compare with When2meet
              </Link>
            </div>
          </div>
        </section>

        <FooterMetaLinks className="pb-4" onOpenFeedback={() => setShowFeedbackDialog(true)} />

        <FeedbackDialog open={showFeedbackDialog} onClose={() => setShowFeedbackDialog(false)} sourceSurface="promo_page" />
      </div>
    </main>
  );
}
