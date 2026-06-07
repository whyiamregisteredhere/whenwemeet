#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${BOT_ENV_FILE:-$ROOT_DIR/deploy/.env.bot}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "skip: bot env file not found at $ENV_FILE"
  exit 0
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

PROVIDER="${BOT_AI_PROVIDER:-disabled}"
MODEL="${BOT_AI_MODEL:-}"
TIMEOUT_MS="${BOT_AI_PROVIDER_TIMEOUT_MS:-8000}"
INPUT="${BOT_PROVIDER_SMOKE_INPUT:-create a vote next week evening America/Toronto 60 minutes}"
NOW_ISO="${BOT_PROVIDER_SMOKE_NOW_ISO:-2026-06-06T12:00:00Z}"

is_placeholder() {
  case "$1" in
    *change-me*|*replace-me*|*replace-with*|*your-*|*example.com*)
      return 0
      ;;
    *)
      return 1
      ;;
  esac
}

case "$PROVIDER" in
  openai)
    if [[ -z "${OPENAI_API_KEY:-}" ]]; then
      echo "skip: BOT_AI_PROVIDER=openai but OPENAI_API_KEY is not set"
      exit 0
    fi
    if is_placeholder "$OPENAI_API_KEY"; then
      echo "error: BOT_AI_PROVIDER=openai but OPENAI_API_KEY is a placeholder" >&2
      exit 1
    fi
    if [[ "$OPENAI_API_KEY" != sk-* ]]; then
      echo "error: BOT_AI_PROVIDER=openai but OPENAI_API_KEY does not start with sk-" >&2
      exit 1
    fi
    ;;
  openrouter)
    if [[ -z "${OPENROUTER_API_KEY:-}" ]]; then
      echo "skip: BOT_AI_PROVIDER=openrouter but OPENROUTER_API_KEY is not set"
      exit 0
    fi
    if is_placeholder "$OPENROUTER_API_KEY"; then
      echo "error: BOT_AI_PROVIDER=openrouter but OPENROUTER_API_KEY is a placeholder" >&2
      exit 1
    fi
    if [[ "$OPENROUTER_API_KEY" != sk-or-* ]]; then
      echo "error: BOT_AI_PROVIDER=openrouter but OPENROUTER_API_KEY does not start with sk-or-" >&2
      exit 1
    fi
    ;;
  disabled|"")
    echo "skip: provider smoke disabled"
    exit 0
    ;;
  *)
    echo "unknown BOT_AI_PROVIDER: $PROVIDER" >&2
    exit 1
    ;;
esac

echo "==> provider smoke: $PROVIDER model=${MODEL:-unset}"

cd "$ROOT_DIR/bot-gateway"
node --loader ts-node/esm <<'NODE'
import { loadConfig } from './src/config.ts';
import { buildIntentProvider } from './src/providers/factory.ts';

const config = loadConfig(process.env);
const provider = buildIntentProvider(config);
if (!provider) {
  console.error('provider factory returned null');
  process.exit(1);
}

const input = process.env.BOT_PROVIDER_SMOKE_INPUT ?? 'create a vote next week evening America/Toronto 60 minutes';
const nowIso = process.env.BOT_PROVIDER_SMOKE_NOW_ISO ?? '2026-06-06T12:00:00Z';

const matrix = [
  {
    name: 'english_explicit_dates',
    text: 'Create a vote for design review on 2026-06-10 and 2026-06-11 from 18:00 to 21:00 America/Toronto, 60 minutes.',
    expect: { timezone: 'America/Toronto', durationMinutes: 60, date: '2026-06-10' }
  },
  {
    name: 'ukrainian_explicit_date',
    text: 'Створи голосування для зустрічі команди 2026-06-10 з 18:00 до 20:00 Europe/Kyiv, тривалість 60 хвилин.',
    expect: { timezone: 'Europe/Kyiv', durationMinutes: 60, date: '2026-06-10' }
  },
  {
    name: 'russian_explicit_date',
    text: 'Создай опрос для встречи команды 2026-06-13 с 18:00 до 20:00 Europe/Moscow, длительность 60 минут.',
    expect: { timezone: 'Europe/Moscow', durationMinutes: 60, date: '2026-06-13' }
  },
  {
    name: 'hindi_explicit_date',
    text: 'टीम मीटिंग के लिए 2026-06-12 को 18:00 से 20:00 Asia/Kolkata में 30 मिनट का वोट बनाओ।',
    expect: { timezone: 'Asia/Kolkata', durationMinutes: 30, date: '2026-06-12' }
  },
  {
    name: 'spanish_explicit_date',
    text: 'Crea una votación para demo el 2026-06-15 de 09:00 a 11:00 Europe/Madrid, duración 45 minutos.',
    expect: { timezone: 'Europe/Madrid', durationMinutes: 45, date: '2026-06-15' }
  },
  {
    name: 'french_explicit_date',
    text: 'Crée un sondage pour la revue produit le 2026-06-18 de 14:00 à 16:00 Europe/Paris, durée 60 minutes.',
    expect: { timezone: 'Europe/Paris', durationMinutes: 60, date: '2026-06-18' }
  },
  {
    name: 'japanese_explicit_date',
    text: '2026-06-20 の 10:00 から 12:00 Asia/Tokyo で 30分のチーム会議投票を作成して。',
    expect: { timezone: 'Asia/Tokyo', durationMinutes: 30, date: '2026-06-20' }
  }
];

function assertExtracted(name, extracted, expect) {
  if (typeof extracted !== 'object' || extracted === null) {
    throw new Error(`${name}: provider returned non-object`);
  }
  if (!('rawText' in extracted)) {
    throw new Error(`${name}: provider result missing rawText`);
  }
  if (extracted.timezone !== expect.timezone) {
    throw new Error(`${name}: expected timezone ${expect.timezone}, got ${extracted.timezone ?? 'missing'}`);
  }
  if (extracted.durationMinutes !== expect.durationMinutes) {
    throw new Error(`${name}: expected duration ${expect.durationMinutes}, got ${extracted.durationMinutes ?? 'missing'}`);
  }
  if (!Array.isArray(extracted.oneTimeDates) || !extracted.oneTimeDates.includes(expect.date)) {
    throw new Error(`${name}: expected date ${expect.date}, got ${JSON.stringify(extracted.oneTimeDates ?? null)}`);
  }
}

try {
  if (process.env.BOT_PROVIDER_SMOKE_MATRIX === '1') {
    const results = [];
    for (const item of matrix) {
      const extracted = await provider.extractIntent({ text: item.text, nowIso });
      assertExtracted(item.name, extracted, item.expect);
      results.push({
        name: item.name,
        timezone: extracted.timezone,
        durationMinutes: extracted.durationMinutes,
        oneTimeDates: extracted.oneTimeDates,
        dailyStartTime: extracted.dailyStartTime,
        dailyEndTime: extracted.dailyEndTime,
        proposedSlots: extracted.proposedSlots
      });
    }
    console.log(JSON.stringify({ ok: true, cases: results }, null, 2));
  } else {
    const extracted = await provider.extractIntent({ text: input, nowIso });
    console.log(JSON.stringify(extracted, null, 2));
    if (typeof extracted !== 'object' || extracted === null) {
      console.error('provider returned non-object');
      process.exit(1);
    }
    if (!('rawText' in extracted)) {
      console.error('provider result missing rawText');
      process.exit(1);
    }
  }
} catch (error) {
  console.error(`provider smoke failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
}
NODE
