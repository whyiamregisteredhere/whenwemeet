import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n';

type FooterMetaLinksProps = {
  onOpenFeedback: () => void;
  className?: string;
};

export function FooterMetaLinks({ onOpenFeedback, className = '' }: FooterMetaLinksProps) {
  const { pick } = useI18n();

  return (
    <div className={`space-y-1 text-center text-xs text-slate-600 ${className}`.trim()}>
      <p>
        {pick(
          'whenwemeet.io is free forever. If it helps, sharing it with friends is highly appreciated.',
          'whenwemeet.io безкоштовний назавжди. Якщо сервіс вам допоміг, будемо дуже вдячні за поширення серед друзів.'
        )}
      </p>
      <p>
        <button type="button" onClick={onOpenFeedback} className="font-semibold text-accent underline">
          {pick('Feedback', 'Відгук')}
        </button>
        {' · '}
        <a href="mailto:000yube@gmail.com" className="font-semibold text-accent underline">
          {pick('Contact', 'Контакт')}
        </a>
        {' · '}
        <Link to="/why-whenwemeet" className="font-semibold text-accent underline">
          {pick('About', 'Про сервіс')}
        </Link>
      </p>
    </div>
  );
}
