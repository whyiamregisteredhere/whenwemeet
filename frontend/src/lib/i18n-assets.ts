import type { Locale as DateFnsLocale } from 'date-fns';

import type { Locale } from './i18n';

export type LoadedI18nAssets = {
  translations: Record<string, string>;
  dateFnsLocale?: DateFnsLocale;
};

export async function loadI18nAssets(locale: Locale): Promise<LoadedI18nAssets> {
  if (locale === 'en' || locale === 'uk') {
    return { translations: {}, dateFnsLocale: undefined };
  }

  const [translationsModule, dateFnsLocale] = await Promise.all([
    locale === 'zh-Hans'
      ? import('./translations-locales/zh-Hans')
      : locale === 'es'
        ? import('./translations-locales/es')
        : locale === 'hi'
          ? import('./translations-locales/hi')
          : locale === 'fr'
            ? import('./translations-locales/fr')
            : locale === 'de'
              ? import('./translations-locales/de')
              : locale === 'pt-BR'
                ? import('./translations-locales/pt-BR')
                : import('./translations-locales/pl'),
    locale === 'zh-Hans'
      ? import('date-fns/locale/zh-CN').then((module) => module.zhCN)
      : locale === 'es'
        ? import('date-fns/locale/es').then((module) => module.es)
        : locale === 'hi'
          ? import('date-fns/locale/hi').then((module) => module.hi)
          : locale === 'fr'
            ? import('date-fns/locale/fr').then((module) => module.fr)
            : locale === 'de'
              ? import('date-fns/locale/de').then((module) => module.de)
              : locale === 'pt-BR'
                ? import('date-fns/locale/pt-BR').then((module) => module.ptBR)
                : import('date-fns/locale/pl').then((module) => module.pl)
  ]);

  return {
    translations: translationsModule.translations,
    dateFnsLocale
  };
}
