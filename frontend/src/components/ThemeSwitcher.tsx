import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';

export function ThemeSwitcher() {
  const { preference, setTheme, setThemePreference } = useTheme();
  const { pick } = useI18n();

  return (
    <div className="inline-flex h-11 rounded-2xl border border-emerald-300/80 bg-white/90 p-1 shadow-[0_6px_16px_rgba(15,118,110,0.12)]">
      <button
        type="button"
        onClick={() => setThemePreference('system')}
        className={`touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold tracking-wide transition ${
          preference === 'system' ? 'bg-ink text-white shadow-sm' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Auto', 'Авто')}
      </button>
      <button
        type="button"
        onClick={() => setTheme('light')}
        className={`touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold tracking-wide transition ${
          preference === 'light' ? 'bg-ink text-white shadow-sm' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Light', 'Світла')}
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        className={`touch-target inline-flex items-center rounded-xl px-3 text-xs font-semibold tracking-wide transition ${
          preference === 'dark' ? 'bg-ink text-white shadow-sm' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Dark', 'Темна')}
      </button>
    </div>
  );
}
