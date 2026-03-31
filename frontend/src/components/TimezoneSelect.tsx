import { ChevronDownIcon } from '@radix-ui/react-icons';
import { getTimeZones } from '@vvo/tzdb';
import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { useI18n } from '../lib/i18n';
import { useDialogA11y } from '../lib/useDialogA11y';
import { useTheme } from '../lib/theme';

type Props = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
};

type TZDBTimeZone = ReturnType<typeof getTimeZones>[number];

type Option = {
  value: string;
  city: string;
  country: string;
  label: string;
  secondary: string;
  offsetLabel: string;
  searchText: string;
  featured: boolean;
};

const FEATURED_TIMEZONES = new Set([
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Vancouver',
  'America/Mexico_City',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Paris',
  'Europe/Madrid',
  'Europe/Rome',
  'Europe/Amsterdam',
  'Europe/Warsaw',
  'Europe/Kyiv',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Bangkok',
  'Asia/Singapore',
  'Asia/Hong_Kong',
  'Asia/Shanghai',
  'Asia/Seoul',
  'Asia/Tokyo',
  'Australia/Sydney',
  'Pacific/Auckland'
]);

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[_/()-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function cityFromTimezoneName(name: string): string {
  if (name === 'UTC') {
    return 'UTC';
  }
  const parts = name.split('/');
  return (parts[parts.length - 1] || name).replace(/_/g, ' ');
}

function formatOffset(minutes: number): string {
  const sign = minutes >= 0 ? '+' : '-';
  const absolute = Math.abs(minutes);
  const hours = Math.floor(absolute / 60)
    .toString()
    .padStart(2, '0');
  const mins = (absolute % 60).toString().padStart(2, '0');
  return `UTC${sign}${hours}:${mins}`;
}

function buildOptions(): Option[] {
  const rawZones = getTimeZones();

  const options = rawZones
    .map((raw: TZDBTimeZone) => {
      const value = raw.name;
      if (!value) {
        return null;
      }

      const countryName = raw.countryName || '';
      const mainCities = raw.mainCities ?? [];
      const group = raw.group ?? [];
      const alternativeName = raw.alternativeName ?? '';
      const abbreviation = raw.abbreviation ?? '';
      const city = mainCities[0] || cityFromTimezoneName(value);
      const country = countryName;
      const offsetMinutes = raw.currentTimeOffsetInMinutes ?? 0;
      const offsetLabel = formatOffset(offsetMinutes);

      const label = country ? `${city}, ${country}` : city;
      const secondary = `${value} · ${offsetLabel}`;

      const searchParts = [
        value,
        city,
        country,
        alternativeName,
        abbreviation,
        ...mainCities,
        ...group,
        raw.countryCode
      ];

      return {
        value,
        city,
        country,
        label,
        secondary,
        offsetLabel,
        searchText: normalizeText(searchParts.filter(Boolean).join(' ')),
        featured: FEATURED_TIMEZONES.has(value)
      } satisfies Option;
    })
    .filter((option): option is Option => option !== null);

  options.sort((a, b) => {
    if (a.featured !== b.featured) {
      return a.featured ? -1 : 1;
    }
    return a.label.localeCompare(b.label);
  });

  return options;
}

const ALL_OPTIONS = buildOptions();

export function TimezoneSelect({ value, onChange, id }: Props) {
  const { pick } = useI18n();
  const { theme } = useTheme();
  const pickerPanelId = useId();
  const pickerTitleId = useId();
  const pickerListboxId = useId();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const ignoreOpenUntilRef = useRef(0);

  function closePicker() {
    setOpen(false);
    setQuery('');
    // Prevent immediate click-through reopening the trigger.
    ignoreOpenUntilRef.current = Date.now() + 250;
  }

  useDialogA11y(open, panelRef, closePicker, {
    initialFocusRef: searchInputRef
  });

  const selected = useMemo(() => {
    return ALL_OPTIONS.find((option) => option.value === value) ?? {
      value,
      city: value,
      country: '',
      label: value,
      secondary: value,
      offsetLabel: '',
      searchText: normalizeText(value),
      featured: false
    };
  }, [value]);

  const browserTimezoneOption = useMemo(() => {
    const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!browserTimezone) {
      return null;
    }
    const matched = ALL_OPTIONS.find((option) => option.value === browserTimezone);
    if (matched) {
      return {
        ...matched,
        secondary: `${matched.secondary} · ${pick('Auto-selected timezone', 'Автоматично вибраний часовий пояс')}`
      };
    }
    return {
      value: browserTimezone,
      city: browserTimezone,
      country: '',
      label: browserTimezone,
      secondary: pick('Auto-selected timezone', 'Автоматично вибраний часовий пояс'),
      offsetLabel: '',
      searchText: normalizeText(browserTimezone),
      featured: true
    } satisfies Option;
  }, [pick]);

  const filtered = useMemo(() => {
    const normalizedQuery = normalizeText(query);
    if (!normalizedQuery) {
      const featured = ALL_OPTIONS.filter((option) => option.featured);
      const preferred = browserTimezoneOption ? [browserTimezoneOption] : [];
      return [...preferred, selected, ...featured].filter(
        (option, index, source) => source.findIndex((item) => item.value === option.value) === index
      );
    }

    return ALL_OPTIONS.filter((option) => option.searchText.includes(normalizedQuery)).slice(0, 120);
  }, [browserTimezoneOption, query, selected]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timeout = window.setTimeout(() => searchInputRef.current?.focus(), 10);
    return () => {
      window.clearTimeout(timeout);
    };
  }, [open]);

  return (
    <div className="relative">
      <button
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={pickerPanelId}
        onClick={() => {
          if (Date.now() < ignoreOpenUntilRef.current) {
            return;
          }
          setOpen(true);
          setQuery('');
        }}
        className="inline-flex h-11 w-full items-center justify-between rounded-xl border border-emerald-200 bg-white px-3 text-left text-sm text-ink shadow-sm outline-none transition focus:border-accent"
      >
        <span className="truncate">{selected.label}</span>
        <ChevronDownIcon />
      </button>

      {open && (
        <>
          <button
            type="button"
            aria-label={pick('Close timezone picker', 'Закрити вибір часового поясу')}
            onClick={closePicker}
            data-dialog-allow-interaction="true"
            className="fixed inset-0 z-40 bg-black/30"
          />
          <div
            id={pickerPanelId}
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={pickerTitleId}
            tabIndex={-1}
            className="timezone-picker-panel safe-bottom-sheet fixed inset-x-0 bottom-0 z-50 max-h-[78vh] rounded-t-2xl border border-emerald-100 bg-white p-3 shadow-panel sm:absolute sm:inset-auto sm:left-0 sm:right-0 sm:top-[calc(100%+8px)] sm:max-h-[360px] sm:rounded-2xl"
          >
            <div className="mb-2 flex items-center justify-between">
              <p id={pickerTitleId} className="text-sm font-semibold text-ink">{pick('Select timezone', 'Оберіть часовий пояс')}</p>
              <button
                type="button"
                onClick={closePicker}
                className="touch-target rounded-md px-2 py-1 text-xs font-semibold text-slate-600 hover:bg-soft"
              >
                {pick('Close', 'Закрити')}
              </button>
            </div>

            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              role="combobox"
              aria-expanded={open}
              aria-controls={pickerListboxId}
              aria-label={pick('Search timezone', 'Пошук часового поясу')}
              placeholder={pick('Search city, country, or timezone', 'Пошук міста, країни або часового поясу')}
              className="mb-2 h-10 w-full rounded-lg border border-emerald-200 px-3 text-sm outline-none focus:border-accent"
            />

            <div id={pickerListboxId} role="listbox" className="max-h-[58vh] overflow-auto sm:max-h-[260px]">
              {filtered.length === 0 ? (
                <p className="px-2 py-2 text-xs text-slate-500">{pick('No matching timezone found.', 'Часовий пояс не знайдено.')}</p>
              ) : (
                filtered.map((option) => (
                  // Keep explicit solid colors so iOS Safari never falls back to unreadable white/gray combos.
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    data-selected={option.value === value ? 'true' : 'false'}
                    onClick={() => {
                      onChange(option.value);
                      closePicker();
                    }}
                    className={`timezone-option block w-full rounded-lg px-3 py-2 text-left transition focus:outline-none ${
                      option.value === value
                        ? 'timezone-option-selected bg-emerald-50 text-slate-900 hover:bg-emerald-100 focus:bg-emerald-100 active:bg-emerald-100 dark:bg-slate-700 dark:text-slate-100 dark:hover:bg-slate-600 dark:focus:bg-slate-600 dark:active:bg-slate-600'
                        : 'text-slate-800 hover:bg-slate-100 focus:bg-slate-100 active:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-700 dark:focus:bg-slate-700 dark:active:bg-slate-700'
                    }`}
                    style={
                      {
                        backgroundColor: option.value === value
                          ? theme === 'dark'
                            ? '#1f2937'
                            : '#eefcf8'
                          : theme === 'dark'
                            ? '#0f172a'
                            : '#ffffff',
                        color: option.value === value
                          ? theme === 'dark'
                            ? '#f8fafc'
                            : '#0f172a'
                          : theme === 'dark'
                            ? '#e5e7eb'
                            : '#1f2937',
                        WebkitTapHighlightColor: 'transparent'
                      }
                    }
                  >
                    <span
                      className={`block truncate text-sm ${option.value === value ? 'font-semibold' : ''}`}
                      style={{
                        color: option.value === value
                          ? theme === 'dark'
                            ? '#f8fafc'
                            : '#0f172a'
                          : theme === 'dark'
                            ? '#e5e7eb'
                            : '#1f2937'
                      }}
                    >
                      {option.label}
                    </span>
                    <span
                      className={`block truncate text-[11px] ${
                        option.value === value ? 'text-slate-600 dark:text-slate-200' : 'text-slate-500 dark:text-slate-300'
                      }`}
                      style={{
                        color: option.value === value
                          ? theme === 'dark'
                            ? '#d1d5db'
                            : '#475569'
                          : theme === 'dark'
                            ? '#94a3b8'
                            : '#64748b'
                      }}
                    >
                      {option.secondary}
                    </span>
                  </button>
                ))
              )}
            </div>

            {!query && (
              <p className="mt-2 px-1 text-[11px] text-slate-500">
                {pick('Showing common timezones. Start typing for full city/country search.', 'Показано популярні часові пояси. Почніть вводити для повного пошуку за містом/країною.')}
              </p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
