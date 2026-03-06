import { useI18n } from '../lib/i18n';
import { useUiTemplate, type UiTemplate } from '../lib/uiTemplate';

const TEMPLATE_OPTIONS: Array<{ id: UiTemplate; label: string; labelUk: string }> = [
  { id: 'classic', label: 'Classic', labelUk: 'Класичний' },
  { id: 'compact', label: 'Compact', labelUk: 'Компактний' },
  { id: 'booking', label: 'Booking', labelUk: 'Букінг' },
  { id: 'workspace', label: 'Board', labelUk: 'Дошка' }
];

export function UITemplateSwitcher() {
  const { template, setTemplate } = useUiTemplate();
  const { pick } = useI18n();

  return (
    <div
      className="inline-flex min-h-11 flex-wrap rounded-xl border border-emerald-300 bg-white p-1"
      aria-label={pick('Layout template', 'Шаблон інтерфейсу')}
    >
      {TEMPLATE_OPTIONS.map((option) => (
        <button
          key={option.id}
          type="button"
          onClick={() => setTemplate(option.id)}
          className={`inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold transition ${
            template === option.id ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
          }`}
        >
          {pick(option.label, option.labelUk)}
        </button>
      ))}
    </div>
  );
}
