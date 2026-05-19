import { useI18n } from '../lib/i18n';

const SUPPORT_EMAIL = 'whenwemeet.suppport@gmail.com';
const FEEDBACK_MAILTO = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('WhenWeMeet feedback')}`;

type FooterMetaLinksProps = {
  className?: string;
};

export function FooterMetaLinks({ className = '' }: FooterMetaLinksProps) {
  const { pick } = useI18n();

  return (
    <div className={`space-y-1 text-center text-xs text-slate-600 ${className}`.trim()}>
      <p>
        {pick(
          'Questions, feedback, or partnership inquiries? Contact:',
          'Питання, відгуки або партнерські запити? Напишіть нам:'
        )}
      </p>
      <p>
        <a href={FEEDBACK_MAILTO} className="font-semibold text-accent underline">
          {pick('Feedback', 'Відгук')}
        </a>
        {' · '}
        <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-accent underline">
          {pick('Contact', 'Контакт')}
        </a>
        {' · '}
        <a href="/why-whenwemeet" className="font-semibold text-accent underline">
          {pick('About', 'Про сервіс')}
        </a>
      </p>
    </div>
  );
}
