import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';

type ThemeSwitcherProps = {
  className?: string;
};

export function ThemeSwitcher({ className = '' }: ThemeSwitcherProps) {
  const { preference, setTheme, setThemePreference } = useTheme();
  const { pick } = useI18n();

  return (
    <div className={`inline-flex w-fit max-w-full min-h-11 flex-wrap rounded-xl border border-emerald-300 bg-white p-1 ${className}`.trim()}>
      <button
        type="button"
        onClick={() => setThemePreference('system')}
        className={`inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold transition ${
          preference === 'system' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Auto', 'Авто')}
      </button>
      <button
        type="button"
        onClick={() => setTheme('light')}
        className={`inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold transition ${
          preference === 'light' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Light', 'Світла')}
      </button>
      <button
        type="button"
        onClick={() => setTheme('dark')}
        className={`inline-flex h-9 items-center rounded-lg px-3 text-sm font-semibold transition ${
          preference === 'dark' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-emerald-50'
        }`}
      >
        {pick('Dark', 'Темна')}
      </button>
    </div>
  );
}
