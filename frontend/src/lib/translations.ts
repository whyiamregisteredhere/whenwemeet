import { translations as deTranslations } from './translations-locales/de';
import { translations as esTranslations } from './translations-locales/es';
import { translations as frTranslations } from './translations-locales/fr';
import { translations as hiTranslations } from './translations-locales/hi';
import { translations as plTranslations } from './translations-locales/pl';
import { translations as ptBRTranslations } from './translations-locales/pt-BR';
import { translations as zhHansTranslations } from './translations-locales/zh-Hans';

export type TranslatedLocale = 'es' | 'fr' | 'de' | 'pt-BR' | 'zh-Hans' | 'hi' | 'pl';

const englishFallbacks = {
  Auto: 'Auto',
  'Any time in range': 'Any time in range',
  'Anything organizer should know': 'Anything organizer should know',
  'Best time': 'Best time',
  'browser-local state may also be stored on the user device to preserve session continuity':
    'browser-local state may also be stored on the user device to preserve session continuity',
  'Cancel edit': 'Cancel edit',
  'Choose a future date.': 'Choose a future date.',
  'Contact prompt': 'Contact prompt',
  'Create now to let people choose any start time in this window.':
    'Create now to let people choose any start time in this window.',
  Dates: 'Dates',
  Dark: 'Dark',
  'Deletion and expiration': 'Deletion and expiration',
  Days: 'Days',
  'Default is auto-detected.': 'Default is auto-detected.',
  'Default is every day. Turn this on only if you want specific weekdays.':
    'Default is every day. Turn this on only if you want specific weekdays.',
  'Edit final time': 'Edit final time',
  'Email or phone': 'Email or phone',
  'Email, WhatsApp, phone': 'Email, WhatsApp, phone',
  'Entire day uses one start per selected day.': 'Entire day uses one start per selected day.',
  'event title, timezone, and slot configuration': 'event title, timezone, and slot configuration',
  'Every day will appear in the grid below.': 'Every day will appear in the grid below.',
  'expired events, votes, and associated participant data are intended to be permanently deleted':
    'expired events, votes, and associated participant data are intended to be permanently deleted',
  'Failed to update final time': 'Failed to update final time',
  'if you create events in Telegram: your Telegram user ID and the group and message of the event card; Telegram CloudStorage keeps your event access on your Telegram account (send /deletemydata to the bot to unlink your ID)':
    'if you create events in Telegram: your Telegram user ID and the group and message of the event card; Telegram CloudStorage keeps your event access on your Telegram account (send /deletemydata to the bot to unlink your ID)',
  'feedback messages and optional feedback contact details':
    'feedback messages and optional feedback contact details',
  'Final time locked': 'Final time locked',
  'For support, feedback, abuse, or security reports, contact:':
    'For support, feedback, abuse, or security reports, contact:',
  'Grid key': 'Grid key',
  Light: 'Light',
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
  'optional contact fields and organizer notes are intended for organizer-facing use':
    'optional contact fields and organizer notes are intended for organizer-facing use',
  'optional notification email addresses': 'optional notification email addresses',
  'optional organizer-only notes or comments': 'optional organizer-only notes or comments',
  'optional participant contact details': 'optional participant contact details',
  'Optional: pick specific slots below, or leave blank to allow any time in the range. Adjust start/end in Advanced.':
    'Optional: pick specific slots below, or leave blank to allow any time in the range. Adjust start/end in Advanced.',
  'Operational logs': 'Operational logs',
  'organizers can delete events': 'organizers can delete events',
  'organizers can see organizer-facing event details and participant details relevant to the event':
    'organizers can see organizer-facing event details and participant details relevant to the event',
  'Participant details': 'Participant details',
  'participant names and availability selections': 'participant names and availability selections',
  'participants can see the event and voting surface':
    'participants can see the event and voting surface',
  'Pick specific times instead': 'Pick specific times instead',
  'Pick the times that could work.': 'Pick the times that could work.',
  'Pick the weekdays voters should see.': 'Pick the weekdays voters should see.',
  'Please add a contact detail.': 'Please add a contact detail.',
  'Please add a short note.': 'Please add a short note.',
  'Previous month': 'Previous month',
  Privacy: 'Privacy',
  'Require a private note': 'Require a private note',
  'Require contact detail': 'Require contact detail',
  'Review & close': 'Review & close',
  'Security / abuse report': 'Security / abuse report',
  'Select dates': 'Select dates',
  'Selected days appear in the grid below.': 'Selected days appear in the grid below.',
  'Share answer': 'Share answer',
  'Share link': 'Share link',
  'Short note for the organizer': 'Short note for the organizer',
  'Start here: choose one-time or recurring.': 'Start here: choose one-time or recurring.',
  'Start here: tap any slot. Votes save automatically.': 'Start here: tap any slot. Votes save automatically.',
  Security: 'Security',
  'Standard operational request metadata may be logged for reliability and abuse prevention, including items like IP address, user agent, referer, route, response status, and timing information.':
    'Standard operational request metadata may be logged for reliability and abuse prevention, including items like IP address, user agent, referer, route, response status, and timing information.',
  'Support, abuse, and security contact': 'Support, abuse, and security contact',
  'The service stores only what is needed to create scheduling polls, let participants vote, help organizers finalize a time, and support optional organizer features such as contact or note collection.':
    'The service stores only what is needed to create scheduling polls, let participants vote, help organizers finalize a time, and support optional organizer features such as contact or note collection.',
  'This page describes the practical data footprint of whenwemeet.io as it exists today. The service is meant for lightweight group scheduling, not for storing sensitive information.':
    'This page describes the practical data footprint of whenwemeet.io as it exists today. The service is meant for lightweight group scheduling, not for storing sensitive information.',
  'Time options': 'Time options',
  'Times shown in': 'Times shown in',
  'Title is optional.': 'Title is optional.',
  'Untitled event': 'Untitled event',
  'Update final time': 'Update final time',
  'Updating...': 'Updating...',
  'Use specific weekdays': 'Use specific weekdays',
  'What may be stored': 'What may be stored',
  'What this service is not for': 'What this service is not for',
  'What whenwemeet.io stores and why': 'What whenwemeet.io stores and why',
  'Who can see what': 'Who can see what',
  'Why data is stored': 'Why data is stored',
  'whenwemeet.io is a side project and not an enterprise compliance platform. Do not put sensitive personal, medical, legal, or secret business information into event titles, notes, comments, or contact fields.':
    'whenwemeet.io is a side project and not an enterprise compliance platform. Do not put sensitive personal, medical, legal, or secret business information into event titles, notes, comments, or contact fields.'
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
