const VISITOR_ID_STORAGE_KEY = 'whenwemeet_experiment_visitor_id';
const VARIANT_STORAGE_PREFIX = 'whenwemeet_experiment_variant_';

function hashString(input: string): number {
  let hash = 5381;
  for (let index = 0; index < input.length; index += 1) {
    hash = (hash * 33) ^ input.charCodeAt(index);
  }
  return hash >>> 0;
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `v_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
}

function getVisitorId(): string {
  if (typeof window === 'undefined') {
    return 'ssr';
  }
  if (import.meta.env.MODE === 'test') {
    return 'test-visitor';
  }
  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && existing.trim()) {
      return existing;
    }
    const created = randomId();
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return `${navigator.userAgent || 'unknown'}::${navigator.language || 'en'}`;
  }
}

export function getExperimentVariant<T extends string>(experiment: string, variants: readonly T[]): T {
  if (!variants.length) {
    throw new Error(`No variants configured for experiment "${experiment}"`);
  }
  if (variants.length === 1) {
    return variants[0];
  }
  if (import.meta.env.MODE === 'test') {
    return variants[0];
  }
  if (typeof window === 'undefined') {
    return variants[0];
  }

  const storageKey = `${VARIANT_STORAGE_PREFIX}${experiment}`;
  try {
    const saved = window.localStorage.getItem(storageKey) as T | null;
    if (saved && variants.includes(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage read issues and fall back to deterministic hash.
  }

  const visitorId = getVisitorId();
  const index = hashString(`${experiment}:${visitorId}`) % variants.length;
  const selected = variants[index];
  try {
    window.localStorage.setItem(storageKey, selected);
  } catch {
    // Ignore storage write issues.
  }
  return selected;
}
