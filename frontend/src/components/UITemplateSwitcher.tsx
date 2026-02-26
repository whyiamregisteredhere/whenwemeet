import { useI18n } from '../lib/i18n';
import { useUiTemplate, type UiTemplate } from '../lib/uiTemplate';

const TEMPLATE_OPTIONS: Array<{ id: UiTemplate; label: string; labelUk: string }> = [
  { id: 'classic', label: 'Classic', labelUk: 'Класичний' },
  { id: 'compact', label: 'Compact', labelUk: 'Компактний' },
  { id: 'booking', label: 'Booking', labelUk: 'Букінг' }
];

export function UITemplateSwitcher() {
  const { template, setTemplate } = useUiTemplate();
  const { pick } = useI18n();

  return (
    <div
      className="inline-flex min-h-11 flex-wrap rounded-2xl border border-emerald-300/80 bg-white/90 p-1 shadow-[0_6px_16px_rgba(15,118,110,0.12)]"
      aria-label={pick('Layout template', 'Шаблон інтерфейсу')}
    >
      {TEMPLATE_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => setTemplate(option.id)}
          className={`inline-flex h-9 items-center rounded-xl px-3 text-xs font-semibold tracking-wide transition ${
            template === option.id ? 'bg-ink text-white shadow-sm' : 'text-slate-600 hover:bg-emerald-50'
          }`}
        >
          {pick(option.label, option.labelUk)}
        </button>
      ))}
    </div>
  );
}
