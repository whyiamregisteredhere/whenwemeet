import fs from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { TRANSLATIONS_BY_LOCALE } from '../lib/translations';

function collectPickEnglishKeys(rootDir: string): string[] {
  const keys = new Set<string>();
  const pattern = /pick\(\s*(['"])((?:\\.|(?!\1).)*)\1\s*,/g;

  function walk(dir: string) {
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

describe('i18n translation coverage', () => {
  it('covers all pick() English keys for every non-uk locale', () => {
    const srcDir = path.resolve(process.cwd(), 'src');
    const keys = collectPickEnglishKeys(srcDir);

    for (const [locale, dictionary] of Object.entries(TRANSLATIONS_BY_LOCALE)) {
      const missing = keys.filter((key) => !(key in dictionary));
      expect(missing, `Missing ${locale} keys`).toEqual([]);
    }
  });
});
