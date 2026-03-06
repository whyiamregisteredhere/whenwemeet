import { SUPPORTED_LOCALES, type Locale, useI18n } from '../lib/i18n';

const LOCALE_LABEL: Record<Locale, string> = {
  en: 'English',
  uk: 'Українська',
  'zh-Hans': '简体中文',
  es: 'Español',
  hi: 'हिन्दी',
  fr: 'Français',
  de: 'Deutsch',
  'pt-BR': 'Português (Brasil)',
  pl: 'Polski'
};

function isLocale(value: string): value is Locale {
  return SUPPORTED_LOCALES.includes(value as Locale);
}

export function LanguageSwitcher() {
  const { locale, setLocale, pick } = useI18n();

  return (
    <div className="w-full">
      <select
        value={locale}
        onChange={(event) => {
          const next = event.target.value;
          if (isLocale(next)) {
            setLocale(next);
          }
        }}
        aria-label={pick('Language', 'Мова')}
        className="h-11 w-full rounded-xl border border-emerald-200 bg-white px-3 text-sm font-semibold text-slate-700 shadow-sm outline-none transition focus:border-accent"
      >
        {SUPPORTED_LOCALES.map((value) => (
          <option key={value} value={value}>
            {LOCALE_LABEL[value]}
          </option>
        ))}
      </select>
    </div>
  );
}
