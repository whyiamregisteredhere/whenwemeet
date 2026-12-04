import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';
import type { Locale as DateFnsLocale } from 'date-fns';
import { loadI18nAssets } from './i18n-assets';

export type Locale = 'en' | 'uk' | 'zh-Hans' | 'es' | 'hi' | 'fr' | 'de' | 'pt-BR' | 'pl';
export const SUPPORTED_LOCALES: ReadonlyArray<Locale> = ['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl'];

type I18nValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  pick: (en: string, uk: string) => string;
};

const STORAGE_KEY = 'whenwemeet_locale';

const I18nContext = createContext<I18nValue | null>(null);
let loadedTranslations: Record<string, string> = {};
let loadedDateFnsLocale: DateFnsLocale | undefined;

function normalizeLocale(value: string): Locale | null {
  const normalized = value.trim().toLowerCase();
  if (!normalized) {
    return null;
  }
  if (normalized === 'en' || normalized.startsWith('en-')) {
    return 'en';
  }
  if (normalized === 'uk' || normalized.startsWith('uk-')) {
    return 'uk';
  }
  if (normalized === 'es' || normalized.startsWith('es-')) {
    return 'es';
  }
  if (normalized === 'fr' || normalized.startsWith('fr-')) {
    return 'fr';
  }
  if (normalized === 'de' || normalized.startsWith('de-')) {
    return 'de';
  }
  if (normalized === 'hi' || normalized.startsWith('hi-')) {
    return 'hi';
  }
  if (normalized === 'pl' || normalized.startsWith('pl-')) {
    return 'pl';
  }
  if (normalized === 'pt-br' || normalized === 'pt' || normalized.startsWith('pt-')) {
    return 'pt-BR';
  }
  if (
    normalized === 'zh-hans' ||
    normalized === 'zh-cn' ||
    normalized === 'zh-sg' ||
    normalized === 'zh' ||
    normalized.startsWith('zh-')
  ) {
    return 'zh-Hans';
  }
  return null;
}

export function translateFromEnglish(locale: Locale, englishText: string): string {
  if (locale === 'en' || locale === 'uk') {
    return englishText;
  }
  return loadedTranslations[englishText] || englishText;
}

function detectInitialLocale(): Locale {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    const saved = normalizeLocale(stored || '');
    if (saved) {
      return saved;
    }
  } catch {
    // continue with browser locale detection
  }

  const browserLocales = [...(navigator.languages || []), navigator.language || ''];
  for (const candidate of browserLocales) {
    const match = normalizeLocale(candidate);
    if (match) {
      return match;
    }
  }

  return 'en';
}

export function getIntlLocale(locale: Locale): string {
  switch (locale) {
    case 'uk':
      return 'uk-UA';
    case 'es':
      return 'es-ES';
    case 'fr':
      return 'fr-FR';
    case 'de':
      return 'de-DE';
    case 'hi':
      return 'hi-IN';
    case 'pl':
      return 'pl-PL';
    case 'pt-BR':
      return 'pt-BR';
    case 'zh-Hans':
      return 'zh-CN';
    default:
      return 'en-US';
  }
}

export function getDateFnsLocale(locale: Locale): DateFnsLocale | undefined {
  return locale === 'en' || locale === 'uk' ? undefined : loadedDateFnsLocale;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale());
  const [localeRevision, setLocaleRevision] = useState(0);

  const setLocale = (next: Locale) => {
    setLocaleState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage write issues
    }
  };

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  useEffect(() => {
    let cancelled = false;

    if (locale === 'en' || locale === 'uk') {
      loadedTranslations = {};
      loadedDateFnsLocale = undefined;
      setLocaleRevision((value) => value + 1);
      return () => {
        cancelled = true;
      };
    }

    void loadI18nAssets(locale).then((assets) => {
      if (cancelled) {
        return;
      }
      loadedTranslations = assets.translations;
      loadedDateFnsLocale = assets.dateFnsLocale;
      setLocaleRevision((value) => value + 1);
    });

    return () => {
      cancelled = true;
    };
  }, [locale]);

  const value = useMemo<I18nValue>(
    () => ({
      locale,
      setLocale,
      pick: (en, uk) => (locale === 'uk' ? uk : translateFromEnglish(locale, en))
    }),
    [locale, localeRevision]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const context = useContext(I18nContext);
  if (!context) {
    throw new Error('useI18n must be used within I18nProvider');
  }
  return context;
}
