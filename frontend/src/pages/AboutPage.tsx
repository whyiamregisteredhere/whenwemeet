import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';

import { FeedbackDialog } from '../components/FeedbackDialog';
import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { usePageMetadata } from '../lib/metadata';
import { SEO_PAGES } from '../lib/seoPages';

const WORKFLOW_STEPS = [
  {
    step: '01',
    title: 'Create the poll',
    body: 'Pick the days, paint the times that could work, and keep the setup short by default.'
  },
  {
    step: '02',
    title: 'Share one link',
    body: 'Drop the poll into the group chat. People open the same link and vote without creating accounts.'
  },
  {
    step: '03',
    title: 'Send one final answer',
    body: 'Lock the winning slot, share it back clearly, and hand people something they can add to calendar.'
  }
] as const;

const PRODUCT_STRENGTHS = [
  {
    eyebrow: 'Local time by default',
    title: 'Participants vote in local time',
    body: 'The organizer keeps one event timezone in the background, but each participant sees the grid in their own local time first.'
  },
  {
    eyebrow: 'Better signal',
    title: 'Three-state voting gives a clearer answer',
    body: 'People can say works, if needed, or cannot make it. The organizer gets better signal than a simple yes or no.'
  },
  {
    eyebrow: 'Stronger finish',
    title: 'The final answer is ready to share',
    body: 'Once the poll is locked, the result is easier to resend, export, and add to calendar than raw poll state.'
  }
] as const;

const COMPARISON_ROWS = [
  {
    old: 'Older poll tools are good at collecting votes, but the group still has to interpret the result and decide what to share back.',
    next: 'whenwemeet.io treats the poll as a workflow: create, share, vote, finalize, and redistribute the answer.'
  },
  {
    old: 'Generic booking tools are designed around one person’s calendar, which adds friction for casual group coordination.',
    next: 'whenwemeet.io is built for groups choosing one time together, with a lighter path for both organizers and participants.'
  },
  {
    old: 'Timezone work often spills into chat or spreadsheets after the poll already exists.',
    next: 'People vote in local time first, so the organizer gets the answer without doing the timezone translation by hand.'
  }
] as const;

const TRUST_POINTS = [
  'No account needed for voters',
  'Votes save automatically as people respond',
  'Organizer access can be restored later',
  'Locked answers can be shared again with calendar links',
  'Old polls expire instead of staying open forever'
] as const;

const USE_CASES = ['Team syncs', 'Study groups', 'Dinners', 'Interview loops', 'Volunteer planning', 'Cross-timezone coordination'] as const;

function PromoHeader() {
  const navItems = [
    { href: '#workflow', label: 'How it works' },
    { href: '#why-switch', label: 'Why it wins' },
    { href: '#trust', label: 'Trust' },
    { href: '#guides', label: 'Guides' }
  ];

  return (
    <header className="sticky top-0 z-20 border-b border-[#e7eadf] bg-[#fbfaf5]/96 backdrop-blur">
      <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-6 px-4 py-4 sm:px-6 lg:px-10">
        <Link to="/about" className="inline-flex items-center gap-3 text-[14px] font-semibold uppercase tracking-[0.08em] text-[#1b241f] no-underline">
          <span className="inline-flex h-4 w-4 rounded-full bg-[#f4b512] shadow-[0_0_0_7px_rgba(244,181,18,0.12)]" />
          whenwemeet.io
        </Link>
        <nav className="hidden items-center gap-8 text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-600 xl:flex">
          {navItems.map((item) => (
            <a key={item.href} href={item.href} className="no-underline transition hover:text-[#1b241f]">
              {item.label}
            </a>
          ))}
        </nav>
        <Link
          to="/"
          className="inline-flex h-11 items-center justify-center rounded-[16px] bg-[#1b241f] px-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline shadow-[0_16px_28px_rgba(27,36,31,0.12)]"
        >
          Create a poll
        </Link>
      </div>
    </header>
  );
}

function Section({
  id,
  eyebrow,
  title,
  body,
  children,
  tone = 'white'
}: {
  id?: string;
  eyebrow: string;
  title: string;
  body?: string;
  children: ReactNode;
  tone?: 'white' | 'soft' | 'dark';
}) {
  const classes =
    tone === 'dark'
      ? 'border-[#1d2b24] bg-[#132019] text-white'
      : tone === 'soft'
        ? 'border-[#ece5d6] bg-[#f8f3e8]'
        : 'border-[#e5e9df] bg-white';
  const eyebrowClass = tone === 'dark' ? 'text-[#f4b512]' : 'text-slate-500';
  const titleClass = tone === 'dark' ? 'text-white' : 'text-[#1b241f]';
  const bodyClass = tone === 'dark' ? 'text-white/72' : 'text-slate-600';

  return (
    <section id={id} className={`rounded-[28px] border px-6 py-8 shadow-[0_16px_42px_rgba(20,32,25,0.05)] sm:px-8 sm:py-10 ${classes}`}>
      <p className={`text-[11px] font-semibold uppercase tracking-[0.18em] ${eyebrowClass}`}>{eyebrow}</p>
      <h2 className={`mt-3 font-display text-[34px] leading-[0.95] tracking-[-0.04em] sm:text-[46px] ${titleClass}`}>{title}</h2>
      {body ? <p className={`mt-4 max-w-3xl text-[15px] leading-8 ${bodyClass}`}>{body}</p> : null}
      <div className="mt-8">{children}</div>
    </section>
  );
}

function WhiteCard({ eyebrow, title, body }: { eyebrow: string; title: string; body: string }) {
  return (
    <article className="rounded-[24px] border border-[#e6eadf] bg-white px-5 py-5 shadow-[0_12px_28px_rgba(20,32,25,0.04)]">
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">{eyebrow}</p>
      <h3 className="mt-3 font-display text-[28px] leading-[0.96] tracking-[-0.03em] text-[#1b241f]">{title}</h3>
      <p className="mt-3 text-sm leading-7 text-slate-700">{body}</p>
    </article>
  );
}

function ComparisonRow({ old, next }: { old: string; next: string }) {
  return (
    <div className="grid gap-3 rounded-[20px] border border-[#e8e2d5] bg-white px-4 py-4 shadow-[0_10px_20px_rgba(20,32,25,0.04)] sm:grid-cols-2">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Older workflow</p>
        <p className="mt-2 text-sm leading-7 text-slate-700">{old}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a6800]">whenwemeet.io</p>
        <p className="mt-2 text-sm leading-7 text-slate-900">{next}</p>
      </div>
    </div>
  );
}

function ResourceCard({ title, body, href }: { title: string; body: string; href: string }) {
  return (
    <Link
      to={href}
      className="block rounded-[24px] border border-[#e5e9df] bg-white px-5 py-5 text-inherit no-underline shadow-[0_14px_32px_rgba(20,32,25,0.05)] transition hover:-translate-y-0.5 hover:border-[#d7ded1]"
    >
      <h3 className="font-display text-[28px] leading-[0.96] tracking-[-0.03em] text-[#1b241f]">{title}</h3>
      <p className="mt-3 text-[15px] leading-7 text-slate-700">{body}</p>
    </Link>
  );
}

export function AboutPage() {
  const [showFeedbackDialog, setShowFeedbackDialog] = useState(false);
  const seoEntryCards = SEO_PAGES.filter((page) =>
    [
      '/alternatives/when2meet',
      '/alternatives/doodle',
      '/guides/schedule-study-group',
      '/guides/find-time-across-time-zones'
    ].includes(page.path)
  );

  usePageMetadata({
    title: 'Find a time your whole group can make | whenwemeet.io',
    description:
      'Create one scheduling poll, share one link, let everyone vote in local time, and finish with a clear final answer. No account needed for voters.',
    path: '/about',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-[#f6f4ed] font-body text-[#1f2721]">
      <PromoHeader />

      <section className="px-4 py-10 sm:px-6 sm:py-14 lg:px-10 lg:py-16">
        <div className="mx-auto grid max-w-[1380px] gap-8 rounded-[34px] border border-[#e7eadf] bg-white px-6 py-8 shadow-[0_20px_60px_rgba(20,32,25,0.06)] sm:px-8 sm:py-10 xl:grid-cols-[minmax(0,1.08fr)_420px] xl:items-center">
          <div className="max-w-4xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#9a6800]">No-login group scheduling</p>
            <h1 className="mt-5 font-display text-[48px] leading-[0.92] tracking-[-0.055em] text-[#18211d] sm:text-[72px] lg:text-[88px]">
              Find a time your whole group can make.
            </h1>
            <p className="mt-6 max-w-3xl text-[18px] leading-8 text-slate-700">
              Create one scheduling poll, share one link, let everyone vote in local time, and finish with a clear final answer. No account needed for voters.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link
                to="/"
                className="inline-flex h-14 items-center justify-center rounded-[18px] bg-[#1b241f] px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-white no-underline shadow-[0_18px_28px_rgba(27,36,31,0.12)]"
              >
                Create a poll
              </Link>
              <a
                href="#workflow"
                className="inline-flex h-14 items-center justify-center rounded-[18px] border border-[#dbe2d7] px-7 text-[15px] font-semibold uppercase tracking-[0.04em] text-[#1b241f] no-underline transition hover:bg-[#f8f6ef]"
              >
                See how it works
              </a>
            </div>
            <div className="mt-8 flex flex-wrap gap-3 text-sm text-slate-600">
              <span className="rounded-full border border-[#e2e7dd] bg-[#fbfaf5] px-4 py-2">No signup for voters</span>
              <span className="rounded-full border border-[#e2e7dd] bg-[#fbfaf5] px-4 py-2">Local time by default</span>
              <span className="rounded-full border border-[#e2e7dd] bg-[#fbfaf5] px-4 py-2">Final answer ready to share</span>
            </div>
          </div>

          <div className="rounded-[28px] border border-[#e8ecdf] bg-[#f8f6ef] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">The workflow</p>
            <div className="mt-4 space-y-3">
              {WORKFLOW_STEPS.map((item) => (
                <div key={item.step} className="rounded-[20px] border border-[#e2e7dd] bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a6800]">{item.step}</p>
                  <h3 className="mt-2 text-[22px] font-semibold leading-[1.05] text-[#1b241f]">{item.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{item.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-[1380px] space-y-6 px-4 pb-10 sm:px-6 lg:px-10 lg:pb-14">
        <Section
          id="workflow"
          eyebrow="How it works"
          title="From idea to final answer in 3 steps"
          body="The product is not just the poll. It helps one person create, share, collect votes, and send the final answer back to the group."
          tone="soft"
        >
          <div className="grid gap-5 lg:grid-cols-3">
            {WORKFLOW_STEPS.map((item) => (
              <WhiteCard key={item.step} eyebrow={item.step} title={item.title} body={item.body} />
            ))}
          </div>
        </Section>

        <Section
          eyebrow="What makes it better"
          title="Built for the whole workflow, not just the grid"
          body="The core poll stays simple. The extra value comes from better voting signal, local-time defaults, and a stronger finish once the group is ready to decide."
        >
          <div className="grid gap-5 lg:grid-cols-3">
            {PRODUCT_STRENGTHS.map((item) => (
              <WhiteCard key={item.title} eyebrow={item.eyebrow} title={item.title} body={item.body} />
            ))}
          </div>
        </Section>

        <Section
          id="why-switch"
          eyebrow="Why groups switch"
          title="Keep the speed. Remove the messy parts after voting."
          body="The product wins when the group needs a quick answer without spreadsheet cleanup, timezone translation, or another round of chat to confirm what was chosen."
          tone="soft"
        >
          <div className="grid gap-4">
            {COMPARISON_ROWS.map((item) => (
              <ComparisonRow key={item.old} old={item.old} next={item.next} />
            ))}
          </div>
        </Section>

        <div className="grid gap-6 xl:grid-cols-[1.02fr_0.98fr]">
          <Section
            id="trust"
            eyebrow="Trust without login"
            title="No-login does not mean fragile"
            body="The product is built for quick group use, but it still gives organizers and participants enough confidence to come back, finish the decision, and share the result again."
          >
            <div className="grid gap-3 sm:grid-cols-2">
              {TRUST_POINTS.map((item, index) => (
                <div key={item} className="rounded-[20px] border border-[#e6eadf] bg-white px-4 py-4 text-sm font-semibold text-slate-800 shadow-[0_10px_20px_rgba(20,32,25,0.04)]">
                  <span className="mr-2 text-slate-400">0{index + 1}</span>
                  {item}
                </div>
              ))}
            </div>
          </Section>

          <Section
            eyebrow="Reuse loop"
            title="One poll often becomes the next one"
            body="A host creates the first poll. The group votes. The final answer gets shared back. The next organizer can reuse the same simple flow instead of starting another long thread."
            tone="soft"
          >
            <div className="grid gap-4">
              <WhiteCard eyebrow="Create" title="One person starts" body="The host picks a short set of realistic times and shares one link." />
              <WhiteCard eyebrow="Respond" title="The group votes quickly" body="Recipients open the link in chat, vote in local time, and move on without signup friction." />
              <WhiteCard eyebrow="Repeat" title="The next organizer reuses the pattern" body="Once the group sees one poll work, the next poll is easier to start and easier to trust." />
            </div>
          </Section>
        </div>

        <Section
          eyebrow="Use it for"
          title="The common group jobs fit on purpose"
          body="This is strongest when a group needs to choose one time together quickly, not when a company wants a heavyweight booking platform."
        >
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {USE_CASES.map((item) => (
              <div key={item} className="rounded-[20px] border border-[#e6eadf] bg-white px-4 py-4 text-sm font-semibold text-slate-800 shadow-[0_10px_20px_rgba(20,32,25,0.04)]">
                {item}
              </div>
            ))}
          </div>
        </Section>

        <Section
          id="guides"
          eyebrow="Need more context?"
          title="Read one page, then create the poll"
          body="Use a guide or comparison only when you need it. If you already know the job, the fastest path is still to create the poll now."
          tone="soft"
        >
          <div className="grid gap-4 lg:grid-cols-2">
            {seoEntryCards.map((page) => (
              <ResourceCard key={page.path} href={page.path} title={page.headline} body={page.intro} />
            ))}
          </div>
        </Section>

        <Section
          eyebrow="Next step"
          title="Create one poll. Share one link. Get one answer."
          body="The fastest way for a group to choose a time without login friction."
          tone="dark"
        >
          <div className="flex flex-wrap gap-3">
            <Link
              to="/"
              className="inline-flex h-12 items-center justify-center rounded-[18px] bg-[#f4b512] px-6 text-sm font-semibold uppercase tracking-[0.04em] text-[#13211b] no-underline"
            >
              Create a poll
            </Link>
            <Link
              to="/alternatives/when2meet"
              className="inline-flex h-12 items-center justify-center rounded-[18px] border border-white/20 px-6 text-sm font-semibold uppercase tracking-[0.04em] text-white no-underline"
            >
              Compare with When2meet
            </Link>
            <button
              type="button"
              onClick={() => setShowFeedbackDialog(true)}
              className="inline-flex h-12 items-center justify-center rounded-[18px] border border-white/20 px-6 text-sm font-semibold uppercase tracking-[0.04em] text-white"
            >
              Share feedback
            </button>
          </div>
        </Section>

        <FooterMetaLinks className="pb-4" onOpenFeedback={() => setShowFeedbackDialog(true)} />

        <FeedbackDialog open={showFeedbackDialog} onClose={() => setShowFeedbackDialog(false)} sourceSurface="promo_page" />
      </div>
    </main>
  );
}
