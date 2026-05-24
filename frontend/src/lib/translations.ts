import { translations as deTranslations } from './translations-locales/de';
import { translations as esTranslations } from './translations-locales/es';
import { translations as frTranslations } from './translations-locales/fr';
import { translations as hiTranslations } from './translations-locales/hi';
import { translations as plTranslations } from './translations-locales/pl';
import { translations as ptBRTranslations } from './translations-locales/pt-BR';
import { translations as zhHansTranslations } from './translations-locales/zh-Hans';

export type TranslatedLocale = 'es' | 'fr' | 'de' | 'pt-BR' | 'zh-Hans' | 'hi' | 'pl';

const englishFallbacks = {
  'Anything organizer should know': 'Anything organizer should know',
  'Best time': 'Best time',
  'Cancel edit': 'Cancel edit',
  'Choose a future date.': 'Choose a future date.',
  'Click multiple dates to include them.': 'Click multiple dates to include them.',
  'Contact prompt': 'Contact prompt',
  Dates: 'Dates',
  Days: 'Days',
  'Default is auto-detected.': 'Default is auto-detected.',
  'Default is every day. Turn this on only if you want specific weekdays.':
    'Default is every day. Turn this on only if you want specific weekdays.',
  'Edit final time': 'Edit final time',
  'Email or phone': 'Email or phone',
  'Email, WhatsApp, phone': 'Email, WhatsApp, phone',
  'Entire day uses one start per selected day.': 'Entire day uses one start per selected day.',
  'Every day will appear in the grid below.': 'Every day will appear in the grid below.',
  'Failed to update final time': 'Failed to update final time',
  'Final time locked': 'Final time locked',
  'Grid key': 'Grid key',
  'Need to adjust it? Update the locked slots below.': 'Need to adjust it? Update the locked slots below.',
  'Next month': 'Next month',
  'Next: pick weekdays.': 'Next: pick weekdays.',
  'No participant details yet.': 'No participant details yet.',
  'No slot selected. Updating now will clear the locked time.': 'No slot selected. Updating now will clear the locked time.',
  Note: 'Note',
  'Note prompt': 'Note prompt',
  'Note to organizer': 'Note to organizer',
  'Number shows people who can make it': 'Number shows people who can make it',
  'One-time is for specific dates. Recurring is for the same weekly pattern.':
    'One-time is for specific dates. Recurring is for the same weekly pattern.',
  'Only visible to organizers.': 'Only visible to organizers.',
  'Optional. Ask for a contact or a private note without changing the main flow.':
    'Optional. Ask for a contact or a private note without changing the main flow.',
  'Optional: pick specific slots below, or leave blank to allow any time in the range. Adjust start/end in Advanced.':
    'Optional: pick specific slots below, or leave blank to allow any time in the range. Adjust start/end in Advanced.',
  'Participant details': 'Participant details',
  'Pick the times that could work.': 'Pick the times that could work.',
  'Pick the weekdays voters should see.': 'Pick the weekdays voters should see.',
  'Please add a contact detail.': 'Please add a contact detail.',
  'Please add a short note.': 'Please add a short note.',
  'Previous month': 'Previous month',
  Privacy: 'Privacy',
  'Require a private note': 'Require a private note',
  'Require contact detail': 'Require contact detail',
  'Review & close': 'Review & close',
  'Select dates': 'Select dates',
  'Selected days appear in the grid below.': 'Selected days appear in the grid below.',
  'Share answer': 'Share answer',
  'Share link': 'Share link',
  'Short note for the organizer': 'Short note for the organizer',
  'Start here: choose one-time or recurring.': 'Start here: choose one-time or recurring.',
  'Start here: tap any slot. Votes save automatically.': 'Start here: tap any slot. Votes save automatically.',
  Security: 'Security',
  'Time options': 'Time options',
  'Times shown in': 'Times shown in',
  'Title is optional.': 'Title is optional.',
  'Untitled event': 'Untitled event',
  'Update final time': 'Update final time',
  'Updating...': 'Updating...',
  'Use specific weekdays': 'Use specific weekdays'
} satisfies Record<string, string>;

export const TRANSLATIONS_BY_LOCALE: Record<TranslatedLocale, Record<string, string>> = {
  es: { ...englishFallbacks, ...esTranslations },
  fr: { ...englishFallbacks, ...frTranslations },
  de: { ...englishFallbacks, ...deTranslations },
  'pt-BR': { ...englishFallbacks, ...ptBRTranslations },
  'zh-Hans': { ...englishFallbacks, ...zhHansTranslations },
  hi: { ...englishFallbacks, ...hiTranslations },
  pl: { ...englishFallbacks, ...plTranslations }
};
