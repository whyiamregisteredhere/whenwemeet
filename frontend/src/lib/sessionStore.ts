import { mirrorCredential } from './telegram';

export type ParticipantCredentials = {
  participantId: string;
  editToken?: string;
};

export type OrganizerEventSummary = {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  createdAt: string;
  updatedAt: string;
};

export type ParticipantEventSummary = {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  joinedAt: string;
  updatedAt: string;
};

export type AvailabilityDraft = {
  participantId?: string;
  timezone: string;
  selectedSlots: string[];
  ifNeededSlots: string[];
  cannotMakeSlots: string[];
  updatedAt: string;
};

const ORGANIZER_EVENTS_LIMIT = 20;
const PARTICIPANT_EVENTS_LIMIT = 30;
const ORGANIZER_COOKIE_DAYS = 3650;

function participantStorageKey(slug: string): string {
  return `whenwemeet:participant:${slug}`;
}

function organizerStorageKey(slug: string): string {
  return `whenwemeet:org:${slug}`;
}

function organizerHintKey(slug: string): string {
  return `whenwemeet:org:hint:${slug}`;
}

function organizerEventsStorageKey(): string {
  return 'whenwemeet:org:events';
}

function participantEventsStorageKey(): string {
  return 'whenwemeet:participant:events';
}

function participantHiddenEventsStorageKey(): string {
  return 'whenwemeet:participant:hidden';
}

function availabilityDraftStorageKey(slug: string): string {
  return `whenwemeet:availability:draft:${slug}`;
}

function cookieName(key: string): string {
  return encodeURIComponent(key);
}

function writeCookie(key: string, rawValue: string, maxAgeDays = 30): void {
  if (typeof document === 'undefined') {
    return;
  }
  const maxAge = maxAgeDays * 24 * 60 * 60;
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookieName(key)}=${encodeURIComponent(rawValue)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

function removeCookie(key: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  const secure = location.protocol === 'https:' ? '; Secure' : '';
  document.cookie = `${cookieName(key)}=; Max-Age=0; Path=/; SameSite=Lax${secure}`;
}

function readCookie(key: string): string | null {
  if (typeof document === 'undefined') {
    return null;
  }
  const target = `${cookieName(key)}=`;
  const entries = document.cookie ? document.cookie.split('; ') : [];
  for (const entry of entries) {
    if (entry.startsWith(target)) {
      return decodeURIComponent(entry.slice(target.length));
    }
  }
  return null;
}

function writeLocalStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore quota/storage errors.
  }
}

function removeLocalStorage(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

function readLocalStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function saveOrganizerAccessHint(slug: string): void {
  const key = organizerHintKey(slug);
  writeLocalStorage(key, '1');
}

export function hasOrganizerAccessHint(slug: string): boolean {
  // Check dedicated hint key first
  const hintLocal = readLocalStorage(organizerHintKey(slug));
  if (hintLocal && hintLocal.trim()) {
    return true;
  }
  // Backward compat: old shared key may still hold a token or '1'
  const legacyKey = organizerStorageKey(slug);
  const legacy = readLocalStorage(legacyKey);
  if (legacy && legacy.trim()) {
    return true;
  }
  const cookie = readCookie(legacyKey);
  if (cookie) {
    writeLocalStorage(organizerHintKey(slug), '1');
    removeCookie(legacyKey);
    return true;
  }
  return false;
}

export function saveOrganizerToken(slug: string, token: string): void {
  if (!slug.trim() || !token.trim()) {
    return;
  }
  const key = organizerStorageKey(slug);
  writeLocalStorage(key, token);
  mirrorCredential(key, token);
  removeCookie(key);
}

export function loadOrganizerToken(slug: string): string | null {
  const key = organizerStorageKey(slug);
  const local = readLocalStorage(key);
  if (local && local !== '1') {
    return local;
  }
  return null;
}

export function clearOrganizerToken(slug: string): void {
  const key = organizerStorageKey(slug);
  removeLocalStorage(key);
  mirrorCredential(key, null);
  removeCookie(key);
  removeLocalStorage(organizerHintKey(slug));
}

export function saveParticipantCredentials(slug: string, credentials: ParticipantCredentials): void {
  const key = participantStorageKey(slug);
  const payload = JSON.stringify(
    credentials.editToken
      ? { participantId: credentials.participantId, editToken: credentials.editToken }
      : { participantId: credentials.participantId }
  );
  writeLocalStorage(key, payload);
  mirrorCredential(key, payload);
  removeCookie(key);
}

export function loadParticipantCredentials(slug: string): ParticipantCredentials | null {
  const key = participantStorageKey(slug);

  const local = readLocalStorage(key);
  if (local) {
    try {
      const parsed = JSON.parse(local) as Partial<ParticipantCredentials>;
      if (parsed.participantId) {
        return parsed.editToken
          ? { participantId: parsed.participantId, editToken: parsed.editToken }
          : { participantId: parsed.participantId };
      }
    } catch {
      // Continue to cookie fallback.
    }
  }

  const cookie = readCookie(key);
  if (!cookie) {
    return null;
  }

  try {
    const parsed = JSON.parse(cookie) as Partial<ParticipantCredentials>;
    if (parsed.participantId) {
      const nextCredentials = parsed.editToken
        ? { participantId: parsed.participantId, editToken: parsed.editToken }
        : { participantId: parsed.participantId };
      saveParticipantCredentials(slug, nextCredentials);
      return nextCredentials;
    }
  } catch {
    return null;
  }

  return null;
}

export function clearParticipantCredentials(slug: string): void {
  const key = participantStorageKey(slug);
  removeLocalStorage(key);
  mirrorCredential(key, null);
  removeCookie(key);
}

function normalizeAvailabilityDraft(raw: unknown): AvailabilityDraft | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const timezone = typeof record.timezone === 'string' ? record.timezone.trim() : '';
  if (!timezone) {
    return null;
  }
  const selectedSlots = Array.isArray(record.selectedSlots) ? record.selectedSlots.filter((item): item is string => typeof item === 'string') : [];
  const ifNeededSlots = Array.isArray(record.ifNeededSlots) ? record.ifNeededSlots.filter((item): item is string => typeof item === 'string') : [];
  const cannotMakeSlots = Array.isArray(record.cannotMakeSlots) ? record.cannotMakeSlots.filter((item): item is string => typeof item === 'string') : [];
  const updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : '';
  const participantId = typeof record.participantId === 'string' && record.participantId.trim() ? record.participantId.trim() : undefined;
  return {
    participantId,
    timezone,
    selectedSlots,
    ifNeededSlots,
    cannotMakeSlots,
    updatedAt: updatedAt || new Date(0).toISOString()
  };
}

export function saveAvailabilityDraft(slug: string, draft: AvailabilityDraft): void {
  if (!slug.trim()) {
    return;
  }
  writeLocalStorage(availabilityDraftStorageKey(slug), JSON.stringify(draft));
}

export function loadAvailabilityDraft(slug: string): AvailabilityDraft | null {
  if (!slug.trim()) {
    return null;
  }
  const local = readLocalStorage(availabilityDraftStorageKey(slug));
  if (!local) {
    return null;
  }
  try {
    return normalizeAvailabilityDraft(JSON.parse(local));
  } catch {
    return null;
  }
}

export function clearAvailabilityDraft(slug: string): void {
  if (!slug.trim()) {
    return;
  }
  removeLocalStorage(availabilityDraftStorageKey(slug));
}

function normalizeOrganizerEventRecord(raw: unknown): OrganizerEventSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const slug = typeof record.slug === 'string' ? record.slug.trim() : '';
  if (!slug) {
    return null;
  }
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const eventType = record.eventType === 'recurring' ? 'recurring' : 'one_time';
  const shareUrl = typeof record.shareUrl === 'string' ? record.shareUrl.trim() : '';
  const createdAt = typeof record.createdAt === 'string' ? record.createdAt : '';
  const updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : '';
  if (!shareUrl) {
    return null;
  }
  return {
    slug,
    title: title || 'Untitled event',
    eventType,
    shareUrl,
    createdAt: createdAt || new Date(0).toISOString(),
    updatedAt: updatedAt || new Date(0).toISOString()
  };
}

function normalizeParticipantEventRecord(raw: unknown): ParticipantEventSummary | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const slug = typeof record.slug === 'string' ? record.slug.trim() : '';
  if (!slug) {
    return null;
  }
  const title = typeof record.title === 'string' ? record.title.trim() : '';
  const eventType = record.eventType === 'recurring' ? 'recurring' : 'one_time';
  const shareUrl = typeof record.shareUrl === 'string' ? record.shareUrl.trim() : '';
  const joinedAt = typeof record.joinedAt === 'string' ? record.joinedAt : '';
  const updatedAt = typeof record.updatedAt === 'string' ? record.updatedAt : '';
  if (!shareUrl) {
    return null;
  }
  return {
    slug,
    title: title || 'Untitled event',
    eventType,
    shareUrl,
    joinedAt: joinedAt || new Date(0).toISOString(),
    updatedAt: updatedAt || new Date(0).toISOString()
  };
}

function writeOrganizerEvents(list: OrganizerEventSummary[]): void {
  const key = organizerEventsStorageKey();
  const payload = JSON.stringify(list.slice(0, ORGANIZER_EVENTS_LIMIT));
  writeLocalStorage(key, payload);
  writeCookie(key, payload, ORGANIZER_COOKIE_DAYS);
}

function writeParticipantEvents(list: ParticipantEventSummary[]): void {
  const key = participantEventsStorageKey();
  const payload = JSON.stringify(list.slice(0, PARTICIPANT_EVENTS_LIMIT));
  writeLocalStorage(key, payload);
  writeCookie(key, payload, ORGANIZER_COOKIE_DAYS);
}

function writeParticipantHiddenEvents(list: string[]): void {
  const key = participantHiddenEventsStorageKey();
  const payload = JSON.stringify(list);
  writeLocalStorage(key, payload);
  writeCookie(key, payload, ORGANIZER_COOKIE_DAYS);
}

export function loadOrganizerEvents(): OrganizerEventSummary[] {
  const key = organizerEventsStorageKey();
  const parse = (raw: string | null): OrganizerEventSummary[] => {
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw) as unknown[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      const cleaned = parsed
        .map((item) => normalizeOrganizerEventRecord(item))
        .filter((item): item is OrganizerEventSummary => item !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, ORGANIZER_EVENTS_LIMIT);
      return cleaned;
    } catch {
      return [];
    }
  };

  const local = parse(readLocalStorage(key));
  if (local.length > 0) {
    return local;
  }
  const cookie = parse(readCookie(key));
  if (cookie.length > 0) {
    writeLocalStorage(key, JSON.stringify(cookie));
  }
  return cookie;
}

export function loadParticipantEvents(): ParticipantEventSummary[] {
  const key = participantEventsStorageKey();
  const parse = (raw: string | null): ParticipantEventSummary[] => {
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw) as unknown[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      const cleaned = parsed
        .map((item) => normalizeParticipantEventRecord(item))
        .filter((item): item is ParticipantEventSummary => item !== null)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .slice(0, PARTICIPANT_EVENTS_LIMIT);
      return cleaned;
    } catch {
      return [];
    }
  };

  const local = parse(readLocalStorage(key));
  if (local.length > 0) {
    return local;
  }
  const cookie = parse(readCookie(key));
  if (cookie.length > 0) {
    writeLocalStorage(key, JSON.stringify(cookie));
  }
  return cookie;
}

function loadParticipantHiddenEvents(): string[] {
  const key = participantHiddenEventsStorageKey();
  const parse = (raw: string | null): string[] => {
    if (!raw) {
      return [];
    }
    try {
      const parsed = JSON.parse(raw) as unknown[];
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
    } catch {
      return [];
    }
  };

  const local = parse(readLocalStorage(key));
  if (local.length > 0) {
    return local;
  }
  const cookie = parse(readCookie(key));
  if (cookie.length > 0) {
    writeLocalStorage(key, JSON.stringify(cookie));
  }
  return cookie;
}

export function saveOrganizerEvent(summary: {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  createdAt?: string;
}): void {
  const now = new Date().toISOString();
  const nextRecord: OrganizerEventSummary = {
    slug: summary.slug.trim(),
    title: summary.title.trim() || 'Untitled event',
    eventType: summary.eventType,
    shareUrl: summary.shareUrl.trim(),
    createdAt: summary.createdAt || now,
    updatedAt: now
  };
  if (!nextRecord.slug || !nextRecord.shareUrl) {
    return;
  }

  const existing = loadOrganizerEvents();
  const same = existing.find((item) => item.slug === nextRecord.slug);
  if (same) {
    nextRecord.createdAt = same.createdAt;
  }

  const merged = [nextRecord, ...existing.filter((item) => item.slug !== nextRecord.slug)]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, ORGANIZER_EVENTS_LIMIT);

  writeOrganizerEvents(merged);
}

export function saveParticipantEvent(summary: {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  joinedAt?: string;
  force?: boolean;
}): void {
  const normalizedSlug = summary.slug.trim();
  if (!normalizedSlug) {
    return;
  }
  const hidden = new Set(loadParticipantHiddenEvents());
  if (summary.force) {
    hidden.delete(normalizedSlug);
    writeParticipantHiddenEvents([...hidden]);
  } else if (hidden.has(normalizedSlug)) {
    return;
  }
  const now = new Date().toISOString();
  const nextRecord: ParticipantEventSummary = {
    slug: normalizedSlug,
    title: summary.title.trim() || 'Untitled event',
    eventType: summary.eventType,
    shareUrl: summary.shareUrl.trim(),
    joinedAt: summary.joinedAt || now,
    updatedAt: now
  };
  if (!nextRecord.shareUrl) {
    return;
  }

  const existing = loadParticipantEvents();
  const same = existing.find((item) => item.slug === nextRecord.slug);
  if (same) {
    nextRecord.joinedAt = same.joinedAt;
  }

  const merged = [nextRecord, ...existing.filter((item) => item.slug !== nextRecord.slug)]
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, PARTICIPANT_EVENTS_LIMIT);

  writeParticipantEvents(merged);
}

export function removeOrganizerEvent(slug: string): void {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) {
    return;
  }

  const remaining = loadOrganizerEvents().filter((item) => item.slug !== normalizedSlug);
  writeOrganizerEvents(remaining);
  clearOrganizerToken(normalizedSlug);
}

export function removeParticipantEvent(slug: string): void {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) {
    return;
  }

  const remaining = loadParticipantEvents().filter((item) => item.slug !== normalizedSlug);
  writeParticipantEvents(remaining);
  const hidden = new Set(loadParticipantHiddenEvents());
  hidden.add(normalizedSlug);
  writeParticipantHiddenEvents([...hidden]);
}

export function purgeStoredEvent(slug: string): void {
  const normalizedSlug = slug.trim();
  if (!normalizedSlug) {
    return;
  }

  const organizerRemaining = loadOrganizerEvents().filter((item) => item.slug !== normalizedSlug);
  writeOrganizerEvents(organizerRemaining);

  const participantRemaining = loadParticipantEvents().filter((item) => item.slug !== normalizedSlug);
  writeParticipantEvents(participantRemaining);

  const hidden = new Set(loadParticipantHiddenEvents());
  if (hidden.delete(normalizedSlug)) {
    writeParticipantHiddenEvents([...hidden]);
  }

  clearOrganizerToken(normalizedSlug);
  clearParticipantCredentials(normalizedSlug);
}
