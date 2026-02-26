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
    <div className="inline-flex w-full rounded-2xl border border-emerald-300/80 bg-white/90 p-1 shadow-[0_6px_16px_rgba(15,118,110,0.12)]">
      <select
        value={locale}
        onChange={(event) => {
          const next = event.target.value;
          if (isLocale(next)) {
            setLocale(next);
          }
        }}
        aria-label={pick('Language', 'Мова')}
        className="touch-target w-full rounded-xl border border-transparent bg-white px-3 text-xs font-semibold tracking-wide text-slate-700 outline-none focus:border-accent"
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
