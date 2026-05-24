import { type ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import { FooterMetaLinks } from '../components/FooterMetaLinks';
import { usePageMetadata } from '../lib/metadata';
import { getSeoPage, SEO_PAGES } from '../lib/seoPages';

function PromoHeader({ navItems }: { navItems: Array<{ href: string; label: string }> }) {
  return (
    <header className="sticky top-0 z-20 border-b border-[#e7eadf] bg-[#fbfaf5]/96 backdrop-blur">
      <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-6 px-4 py-4 sm:px-6 lg:px-10">
        <a href="/why-whenwemeet" className="inline-flex items-center gap-3 text-[14px] font-semibold uppercase tracking-[0.08em] text-[#1b241f] no-underline">
          <span className="inline-flex h-4 w-4 rounded-full bg-[#f4b512] shadow-[0_0_0_7px_rgba(244,181,18,0.12)]" />
          whenwemeet.io
        </a>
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

function ComparisonRow({ left, right }: { left: string; right: string }) {
  return (
    <div className="grid gap-3 rounded-[20px] border border-[#e8e2d5] bg-white px-4 py-4 shadow-[0_10px_20px_rgba(20,32,25,0.04)] sm:grid-cols-2">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">Other tools</p>
        <p className="mt-2 text-sm leading-7 text-slate-700">{left}</p>
      </div>
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a6800]">whenwemeet.io</p>
        <p className="mt-2 text-sm leading-7 text-slate-900">{right}</p>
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

function SeoHero({ page }: { page: NonNullable<ReturnType<typeof getSeoPage>> }) {
  const heroPoints =
    page.section === 'alternatives'
      ? [
          {
            eyebrow: 'Faster start',
            title: 'Keep the visual poll',
            body: 'Start quickly without turning group planning into a booking workflow.'
          },
          {
            eyebrow: 'Better voting',
            title: 'Let people respond in local time',
            body: 'Participants see the right time first instead of translating slots manually.'
          },
          {
            eyebrow: 'Cleaner finish',
            title: 'Leave with a final answer',
            body: 'Share the locked result back to the group instead of leaving the decision inside the grid.'
          }
        ]
      : [
          {
            eyebrow: 'Step 1',
            title: 'Frame the realistic window',
            body: page.bullets[0] ?? 'Pick a short, realistic set of options so the group actually responds.'
          },
          {
            eyebrow: 'Step 2',
            title: 'Share one clear poll',
            body: page.bullets[1] ?? 'Send one link into the existing chat and let people respond in their own time.'
          },
          {
            eyebrow: 'Step 3',
            title: 'Lock and redistribute',
            body: page.bullets[3] ?? 'Use the final answer as the thing you send back to the group.'
          }
        ];

  return (
    <section className="px-4 py-10 sm:px-6 sm:py-14 lg:px-10 lg:py-16">
      <div className="mx-auto grid max-w-[1380px] gap-8 rounded-[34px] border border-[#e7eadf] bg-white px-6 py-8 shadow-[0_20px_60px_rgba(20,32,25,0.06)] sm:px-8 sm:py-10 xl:grid-cols-[minmax(0,1.08fr)_420px] xl:items-center">
        <div className="max-w-4xl">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#9a6800]">{page.eyebrow}</p>
          <h1 className="mt-5 font-display text-[48px] leading-[0.92] tracking-[-0.055em] text-[#18211d] sm:text-[72px] lg:text-[88px]">
            {page.headline}
          </h1>
          <p className="mt-6 max-w-3xl text-[18px] leading-8 text-slate-700">{page.intro}</p>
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
              {page.section === 'alternatives' ? 'See the comparison' : 'Use the guide'}
            </a>
          </div>
        </div>

        <div className="rounded-[28px] border border-[#e8ecdf] bg-[#f8f6ef] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">What changes</p>
          <div className="mt-4 space-y-3">
            {heroPoints.map((item) => (
              <div key={item.title} className="rounded-[20px] border border-[#e2e7dd] bg-white px-4 py-4">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#9a6800]">{item.eyebrow}</p>
                <h3 className="mt-2 text-[22px] font-semibold leading-[1.05] text-[#1b241f]">{item.title}</h3>
                <p className="mt-2 text-sm leading-6 text-slate-700">{item.body}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

function GuideBody({ page, related }: { page: NonNullable<ReturnType<typeof getSeoPage>>; related: typeof SEO_PAGES[number][] }) {
  const guideSteps = [
    { eyebrow: 'Step 1', title: 'Keep the setup realistic', body: page.bullets[0] ?? 'Start with a short range people can answer quickly.' },
    { eyebrow: 'Step 2', title: 'Share while context is fresh', body: page.bullets[1] ?? 'Send the poll while the group still remembers what the meeting is for.' },
    { eyebrow: 'Step 3', title: 'Use the answer, not just the grid', body: page.bullets[3] ?? 'Redistribute the final choice once enough people have voted.' }
  ];

  return (
    <div className="mx-auto max-w-[1380px] space-y-6 px-4 pb-10 sm:px-6 lg:px-10 lg:pb-14">
      <Section
        id="workflow"
        eyebrow="Use the guide"
        title="Move from rough intent to one real answer"
        body="A useful scheduling guide should help the organizer decide what to do next, not send them into a long content maze."
        tone="soft"
      >
        <div className="grid gap-5 lg:grid-cols-3">
          {guideSteps.map((item) => (
            <WhiteCard key={item.title} eyebrow={item.eyebrow} title={item.title} body={item.body} />
          ))}
        </div>
      </Section>

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Section
          eyebrow="What whenwemeet adds"
          title="The guide becomes easier when the product does the hard parts"
          body="These guides matter most when the tool already reduces timezone translation, signup friction, and messy closeout after the poll."
        >
          <div className="grid gap-4">
            <WhiteCard eyebrow="Local time" title="Participants vote in their own timezone" body="The organizer keeps one event, but each participant sees the grid in local time first." />
            <WhiteCard eyebrow="No-login" title="The group can respond without setup" body="This matters for casual groups, student clubs, and ad hoc plans where nobody wants another account." />
            <WhiteCard eyebrow="Final answer" title="The end state is easy to resend" body="Locking the result gives the organizer something clearer to share back than raw poll state." />
          </div>
        </Section>

        <Section
          eyebrow="Read next"
          title="Open one more page only if you need it"
          body="Use adjacent pages to solve the next real scheduling question, then create the poll while the group context is still fresh."
          tone="soft"
        >
          <div className="grid gap-4">
            {page.links.map((item) => (
              <ResourceCard key={item.href} href={item.href} title={item.label} body="Open the next relevant guide or comparison, not a generic library page." />
            ))}
          </div>
        </Section>
      </div>

      <Section
        id="library"
        eyebrow="Library"
        title="Explore the full library"
        body="These pages cover the highest-intent scheduling jobs people search for before they are ready to create and share a poll."
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {related.map((item) => (
            <ResourceCard key={item.path} href={item.path} title={item.headline} body={item.intro} />
          ))}
        </div>
      </Section>
    </div>
  );
}

function AlternativeBody({ page, related }: { page: NonNullable<ReturnType<typeof getSeoPage>>; related: typeof SEO_PAGES[number][] }) {
  return (
    <div className="mx-auto max-w-[1380px] space-y-6 px-4 pb-10 sm:px-6 lg:px-10 lg:pb-14">
      <Section
        id="workflow"
        eyebrow="Why people switch"
        title="The grid is only part of the job"
        body="The real comparison is not only how people mark availability. It is how quickly a group starts, how easily they respond, and how clearly the organizer closes the loop."
        tone="soft"
      >
        <div className="grid gap-4">
          <ComparisonRow left="People still need extra chat messages to understand what to do next after the poll opens." right="One link leads directly into the poll, and the locked answer becomes something the organizer can share back cleanly." />
          <ComparisonRow left="Mobile voting feels secondary once the link opens inside a chat app." right="The voting path is built around phone opens, local-time views, and a faster first interaction." />
          <ComparisonRow left="The organizer still does manual interpretation after enough people vote." right="Best-time visibility and final-answer distribution make the result easier to choose and easier to send back." />
        </div>
      </Section>

      <div className="grid gap-6 xl:grid-cols-[1fr_1fr]">
        <Section
          eyebrow="What stays simple"
          title="Keep the speed. Add a better finish."
          body="The product should still feel easy to start, but it should leave the group with a clearer outcome than older poll tools or heavier booking software."
        >
          <div className="grid gap-4">
            <WhiteCard eyebrow="Start" title="Short simple path" body="The default path stays short. Advanced controls exist, but they do not take over the first action." />
            <WhiteCard eyebrow="Respond" title="Local-time voting" body="Participants open one link and see times in their own timezone before they do anything else." />
            <WhiteCard eyebrow="Finish" title="Final answer clarity" body="The result is meant to be shared back, exported, and added to calendar instead of living only inside the poll." />
          </div>
        </Section>

        <Section
          eyebrow="Read next"
          title="See the related use case"
          body="Comparison pages work best when they connect directly to the next real scheduling problem the visitor already has."
          tone="soft"
        >
          <div className="grid gap-4">
            {page.links.map((item) => (
              <ResourceCard key={item.href} href={item.href} title={item.label} body="Open the adjacent guide or comparison to see the same workflow from another high-intent angle." />
            ))}
          </div>
        </Section>
      </div>

      <Section
        id="library"
        eyebrow="Library"
        title="Explore the full library"
        body="Alternatives work best when they sit inside a wider set of useful guides and use-case pages."
      >
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {related.map((item) => (
            <ResourceCard key={item.path} href={item.path} title={item.headline} body={item.intro} />
          ))}
        </div>
      </Section>
    </div>
  );
}

export function SeoContentPage() {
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
      <main className="min-h-screen bg-[#f6f4ed] px-4 py-6 font-body text-[#1f2721] sm:px-6 sm:py-8">
        <div className="mx-auto max-w-[1320px] rounded-[30px] border border-[#dde6df] bg-white px-6 py-10 shadow-[0_18px_50px_rgba(15,27,22,0.07)] sm:px-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-700">Link unavailable</p>
          <h1 className="mt-3 font-display text-[36px] leading-tight tracking-[-0.04em] text-[#1b241f] sm:text-[48px]">Page not found</h1>
          <p className="mt-4 max-w-2xl text-[15px] leading-8 text-slate-600">Try another guide or return to the scheduler.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link
              to="/"
              className="inline-flex h-12 items-center rounded-[16px] bg-[#1b241f] px-5 text-sm font-semibold uppercase tracking-[0.04em] text-white no-underline"
            >
              Create event
            </Link>
            <Link
              to="/guides/timezone"
              className="inline-flex h-12 items-center rounded-[16px] border border-slate-300 bg-white px-5 text-sm font-semibold uppercase tracking-[0.04em] text-slate-800 no-underline"
            >
              Open guide
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const related = SEO_PAGES.filter((item) => item.path !== page.path).slice(0, 6);
  const navItems =
    page.section === 'alternatives'
      ? [
          { href: '#workflow', label: 'Comparison' },
          { href: '#library', label: 'Library' }
        ]
      : [
          { href: '#workflow', label: 'Guide' },
          { href: '#library', label: 'Library' }
        ];

  return (
    <main className="min-h-screen bg-[#f6f4ed] font-body text-[#1f2721]">
      <PromoHeader navItems={navItems} />
      <SeoHero page={page} />
      {page.section === 'alternatives' ? <AlternativeBody page={page} related={related} /> : <GuideBody page={page} related={related} />}

      <div className="mx-auto max-w-[1380px] px-4 pb-10 sm:px-6 lg:px-10 lg:pb-14">
        <Section
          eyebrow="Next step"
          title={page.section === 'alternatives' ? 'Compare the workflow, then create the poll' : 'Use the guide, then create the poll'}
          body={
            page.section === 'alternatives'
              ? 'The strongest proof is still a real poll. Create one, share it, and see how quickly the group reaches a final answer.'
              : 'The best guide is the one that leads directly into action. Create the poll while the group context is still fresh.'
          }
          tone="dark"
        >
          <div className="flex flex-wrap gap-4">
            <Link
              to="/"
              className="inline-flex h-12 items-center justify-center rounded-[18px] bg-[#f4b512] px-6 text-sm font-semibold uppercase tracking-[0.04em] text-[#13211b] no-underline"
            >
              Create event
            </Link>
            <a
              href="/why-whenwemeet"
              className="inline-flex h-12 items-center justify-center rounded-[18px] border border-white/20 px-6 text-sm font-semibold uppercase tracking-[0.04em] text-white no-underline"
            >
              About whenwemeet.io
            </a>
          </div>
        </Section>

        <FooterMetaLinks className="mt-6 pb-4" />
      </div>
    </main>
  );
}
