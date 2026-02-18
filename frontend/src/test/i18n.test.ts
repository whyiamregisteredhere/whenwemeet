import { describe, expect, it } from 'vitest';

import { SUPPORTED_LOCALES, translateFromEnglish, type Locale } from '../lib/i18n';

describe('translateFromEnglish', () => {
  it('returns localized Create event labels for supported non-uk locales', () => {
    const expected: Record<Exclude<Locale, 'en' | 'uk'>, string> = {
      'zh-Hans': '创建活动',
      es: 'Crear evento',
      hi: 'ईवेंट बनाएं',
      fr: 'Créer un événement',
      de: 'Veranstaltung erstellen',
      'pt-BR': 'Criar evento',
      pl: 'Utwórz wydarzenie'
    };

    for (const [locale, label] of Object.entries(expected) as Array<[Exclude<Locale, 'en' | 'uk'>, string]>) {
      expect(translateFromEnglish(locale, 'Create event')).toBe(label);
    }
  });

  it('falls back to english when a key is unknown', () => {
    expect(translateFromEnglish('es', '__missing_translation_key__')).toBe('__missing_translation_key__');
  });

  it('keeps supported locales ordered by priority', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'uk', 'zh-Hans', 'es', 'hi', 'fr', 'de', 'pt-BR', 'pl']);
  });
});
