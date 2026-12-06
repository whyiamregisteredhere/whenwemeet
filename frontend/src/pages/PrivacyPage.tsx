import { Link } from 'react-router-dom';

import { usePageMetadata } from '../lib/metadata';
import { useI18n } from '../lib/i18n';

const SUPPORT_EMAIL = '000yube@gmail.com';
const SECURITY_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('whenwemeet.io security or abuse report')}`;

function Section({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-[24px] border border-slate-200 bg-white px-5 py-5 shadow-[0_12px_28px_rgba(20,32,25,0.04)] sm:px-6">
      <h2 className="text-[24px] font-semibold leading-tight text-ink sm:text-[28px]">{title}</h2>
      <div className="mt-4 space-y-3 text-sm leading-7 text-slate-700">{children}</div>
    </section>
  );
}

export function PrivacyPage() {
  const { pick } = useI18n();

  usePageMetadata({
    title: 'Privacy | whenwemeet.io',
    description:
      'What whenwemeet.io may store, who can see it, how event data is deleted, and how to contact support or report abuse.',
    path: '/privacy',
    type: 'website'
  });

  return (
    <main className="min-h-screen bg-canvas text-ink">
      <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-3xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              {pick('Privacy', 'Приватність')}
            </p>
            <h1 className="mt-3 text-[38px] font-semibold leading-[0.98] tracking-[-0.04em] text-ink sm:text-[52px]">
              {pick('What whenwemeet.io stores and why', 'Що зберігає whenwemeet.io і навіщо')}
            </h1>
            <p className="mt-4 text-base leading-7 text-slate-700">
              {pick(
                'This page describes the practical data footprint of whenwemeet.io as it exists today. The service is meant for lightweight group scheduling, not for storing sensitive information.',
                'Ця сторінка описує практичний обсяг даних, які використовує whenwemeet.io сьогодні. Сервіс призначений для легкого групового планування, а не для зберігання чутливої інформації.'
              )}
            </p>
          </div>
          <Link
            to="/"
            className="inline-flex h-11 items-center justify-center rounded-2xl bg-accent px-5 text-[13px] font-semibold uppercase tracking-[0.08em] text-white no-underline"
          >
            {pick('Create event', 'Створити подію')}
          </Link>
        </div>

        <div className="grid gap-5">
          <Section title={pick('What may be stored', 'Що може зберігатися')}>
            <ul className="list-disc space-y-2 pl-5">
              <li>{pick('event title, timezone, and slot configuration', 'назва події, часовий пояс і конфігурація слотів')}</li>
              <li>{pick('participant names and availability selections', 'імена учасників і вибрані ними варіанти доступності')}</li>
              <li>{pick('optional participant contact details', 'необовʼязкові контактні дані учасників')}</li>
              <li>{pick('optional organizer-only notes or comments', 'необовʼязкові приватні нотатки або коментарі для організатора')}</li>
              <li>{pick('optional notification email addresses', 'необовʼязкові адреси електронної пошти для сповіщень')}</li>
              <li>{pick('feedback messages and optional feedback contact details', 'повідомлення з відгуками та необовʼязкові контактні дані для відповіді')}</li>
              <li>{pick(
                'if you create events in Telegram: your Telegram user ID and the group and message of the event card; Telegram CloudStorage keeps your event access on your Telegram account (send /deletemydata to the bot to unlink your ID)',
                'якщо ви створюєте події в Telegram: ваш ідентифікатор Telegram, а також група й повідомлення картки події; Telegram CloudStorage зберігає доступ до ваших подій у вашому обліковому записі Telegram (надішліть боту /deletemydata, щоб відвʼязати свій ідентифікатор)'
              )}</li>
              <li>{pick(
                'if you set up events from Discord: your Discord user ID and the server, channel and message of the event card; they are deleted together with the event',
                'якщо ви створюєте події з Discord: ваш ідентифікатор Discord, а також сервер, канал і повідомлення картки події; вони видаляються разом із подією'
              )}</li>
            </ul>
          </Section>

          <Section title={pick('Why data is stored', 'Навіщо зберігаються дані')}>
            <p>
              {pick(
                'The service stores only what is needed to create scheduling polls, let participants vote, help organizers finalize a time, and support optional organizer features such as contact or note collection.',
                'Сервіс зберігає лише те, що потрібно для створення опитувань, голосування учасників, вибору фінального часу та додаткових функцій організатора, таких як збір контактів або нотаток.'
              )}
            </p>
          </Section>

          <Section title={pick('Who can see what', 'Хто що бачить')}>
            <ul className="list-disc space-y-2 pl-5">
              <li>{pick('participants can see the event and voting surface', 'учасники можуть бачити подію та інтерфейс голосування')}</li>
              <li>{pick('organizers can see organizer-facing event details and participant details relevant to the event', 'організатори можуть бачити організаторські деталі події та відповідні дані учасників')}</li>
              <li>{pick('optional contact fields and organizer notes are intended for organizer-facing use', 'необовʼязкові контакти та нотатки призначені для перегляду організатором')}</li>
            </ul>
          </Section>

          <Section title={pick('Deletion and expiration', 'Видалення та завершення терміну дії')}>
            <ul className="list-disc space-y-2 pl-5">
              <li>{pick('organizers can delete events', 'організатори можуть видаляти події')}</li>
              <li>
                {pick(
                  'events, their votes and names are permanently deleted 14 days after the last date; weekly events after 60 days without visits',
                  'події, їхні голоси та імена остаточно видаляються через 14 днів після останньої дати; щотижневі події — після 60 днів без відвідувань'
                )}
              </li>
              <li>
                {pick(
                  'browser-local state may also be stored on the user device to preserve session continuity',
                  'локальний стан браузера також може зберігатися на пристрої користувача для збереження сесії'
                )}
              </li>
            </ul>
          </Section>

          <Section title={pick('Operational logs', 'Операційні журнали')}>
            <p>
              {pick(
                'Standard operational request metadata may be logged for reliability and abuse prevention, including items like IP address, user agent, referer, route, response status, and timing information.',
                'Стандартні технічні метадані запитів можуть журналюватися для стабільності та запобігання зловживанням, включно з IP-адресою, user agent, referer, маршрутом, статусом відповіді та часовими показниками.'
              )}
            </p>
          </Section>

          <Section title={pick('Support, abuse, and security contact', 'Підтримка, зловживання та безпека')}>
            <p>
              {pick(
                'For support, feedback, abuse, or security reports, contact:',
                'Для підтримки, відгуків, повідомлень про зловживання або безпекові проблеми звертайтесь:'
              )}
            </p>
            <div className="flex flex-wrap gap-3">
              <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-accent underline">
                {SUPPORT_EMAIL}
              </a>
              <a href={SECURITY_MAILTO} className="font-semibold text-accent underline">
                {pick('Security / abuse report', 'Повідомити про проблему безпеки / зловживання')}
              </a>
            </div>
          </Section>

          <Section title={pick('What this service is not for', 'Для чого сервіс не призначений')}>
            <p>
              {pick(
                'whenwemeet.io is a side project and not an enterprise compliance platform. Do not put sensitive personal, medical, legal, or secret business information into event titles, notes, comments, or contact fields.',
                'whenwemeet.io — це сайд-проєкт, а не корпоративна платформа відповідності вимогам. Не розміщуйте в назвах подій, нотатках, коментарях або контактних полях чутливі персональні, медичні, юридичні чи секретні бізнес-дані.'
              )}
            </p>
          </Section>
        </div>
      </div>
    </main>
  );
}
