import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { TRANSLATIONS_BY_LOCALE } from '../lib/translations';

function collectPickEnglishKeys(rootDir: string): string[] {
  const keys = new Set<string>();
  const pattern = /pick\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,/g;
  const testsDir = path.join(rootDir, 'test');

  function walk(dir: string) {
    if (dir === testsDir) {
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile() || (!full.endsWith('.ts') && !full.endsWith('.tsx'))) {
        continue;
      }
      const source = fs.readFileSync(full, 'utf8');
      let match: RegExpExecArray | null = null;
      while ((match = pattern.exec(source)) !== null) {
        const quote = match[1];
        const raw = match[2];
        const unescaped = quote === "'" ? raw.replace(/\\'/g, "'") : raw.replace(/\\"/g, '"');
        keys.add(unescaped);
      }
    }
  }

  walk(rootDir);
  return [...keys].sort();
}

const MAX_UNTRANSLATED_FALLBACKS: Record<string, number> = {
  es: 163,
  fr: 180,
  de: 179,
  'pt-BR': 178,
  'zh-Hans': 175,
  hi: 175,
  pl: 177
};

const MUST_TRANSLATE_ENABLED_KEYS = [
  'Permanent organizer link',
  'Permanent organizer link copied.',
  'Permanent organizer link restored.',
  'Planning mode',
  'Simple',
  'Advanced',
  'Full controls: exact slot painting.',
  'Quick summary',
  'Paint vote type',
  'If needed',
  "Can't make",
  'Create your own poll',
  'Plan your own',
  'Share results',
  'Share results PNG',
  'Share final answer PNG',
  "You're back",
  'We restored your previous vote on this device.',
  'Next step',
  'Get the first vote',
  'Share the poll now to collect the first response.',
  'Keep collecting responses',
  'Ready to close soon',
  'Best time spots are ready. Review them, then close voting when you are comfortable.',
  'Open share tools',
  'After create, you will get one share link plus organizer controls for reminders and finalization.',
  'Download ICS or add this finalized time directly to Google Calendar / Outlook.',
  'Export a finalized result card as PNG.',
  'Export the final answer card as PNG.',
  'Final answer PNG downloaded.',
  'No slot selected. Finalizing now will close voting without a locked time.',
  'Pick final times only if you want to lock a specific answer. Leave everything unchecked to close voting without one.',
  'Close voting and lock selected times',
  'Close voting without final time',
  'Clear selection',
  'Clear locked time',
  'Use the close-voting panel above to lock a final time or close without one.'
];

describe('i18n translation coverage', () => {
  const srcDir = path.resolve(process.cwd(), 'src');
  const keys = collectPickEnglishKeys(srcDir);

  it.each(Object.entries(TRANSLATIONS_BY_LOCALE))('covers all pick() English keys for locale %s', (locale, dictionary) => {
    const missing = keys.filter((key) => !(key in dictionary));
    expect(missing, `Missing ${locale} keys`).toEqual([]);
  });

  it.each(Object.entries(TRANSLATIONS_BY_LOCALE))(
    'does not increase untranslated fallback keys for locale %s',
    (locale, dictionary) => {
      const untranslated = keys.filter((key) => dictionary[key] === key);
      expect(
        untranslated.length,
        `${locale} untranslated fallback count grew. First keys: ${untranslated.slice(0, 20).join(' | ')}`
      ).toBeLessThanOrEqual(MAX_UNTRANSLATED_FALLBACKS[locale] ?? 0);
    }
  );

  it.each(Object.entries(TRANSLATIONS_BY_LOCALE))(
    'fully translates critical enabled-flow keys for locale %s',
    (locale, dictionary) => {
      const untranslatedCritical = MUST_TRANSLATE_ENABLED_KEYS.filter((key) => dictionary[key] === key);
      expect(untranslatedCritical, `${locale} still falls back to English for enabled-flow keys`).toEqual([]);
    }
  );
});
