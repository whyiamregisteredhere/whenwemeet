import { translations as deTranslations } from './translations-locales/de';
import { translations as esTranslations } from './translations-locales/es';
import { translations as frTranslations } from './translations-locales/fr';
import { translations as hiTranslations } from './translations-locales/hi';
import { translations as plTranslations } from './translations-locales/pl';
import { translations as ptBRTranslations } from './translations-locales/pt-BR';
import { translations as zhHansTranslations } from './translations-locales/zh-Hans';

export type TranslatedLocale = 'es' | 'fr' | 'de' | 'pt-BR' | 'zh-Hans' | 'hi' | 'pl';

export const TRANSLATIONS_BY_LOCALE: Record<TranslatedLocale, Record<string, string>> = {
  es: esTranslations,
  fr: frTranslations,
  de: deTranslations,
  'pt-BR': ptBRTranslations,
  'zh-Hans': zhHansTranslations,
  hi: hiTranslations,
  pl: plTranslations
};
