export type ParticipantCredentials = {
  participantId: string;
  editToken: string;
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

type ParticipantRecoveryParticipantEventV1 = {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  joinedAt: string;
  updatedAt: string;
  participantId: string;
  editToken: string;
};

type ParticipantRecoveryOrganizerEventV1 = {
  slug: string;
  title: string;
  eventType: 'one_time' | 'recurring';
  shareUrl: string;
  createdAt: string;
  updatedAt: string;
  organizerToken: string;
};

type ParticipantRecoveryPayloadV1 = {
  version: 1;
  generatedAt: string;
  events?: ParticipantRecoveryParticipantEventV1[]; // legacy v1 field
  participantEvents?: ParticipantRecoveryParticipantEventV1[];
  organizerEvents?: ParticipantRecoveryOrganizerEventV1[];
};

const ORGANIZER_EVENTS_LIMIT = 20;
const PARTICIPANT_EVENTS_LIMIT = 30;
const ORGANIZER_COOKIE_DAYS = 3650;

function participantStorageKey(slug: string): string {
  return `commontime:participant:${slug}`;
}

function organizerStorageKey(slug: string): string {
  return `commontime:org:${slug}`;
}

function organizerEventsStorageKey(): string {
  return 'commontime:org:events';
}

function participantEventsStorageKey(): string {
  return 'commontime:participant:events';
}

function participantHiddenEventsStorageKey(): string {
  return 'commontime:participant:hidden';
}

function cookieName(key: string): string {
  return `ct_${encodeURIComponent(key)}`;
}

function writeCookie(key: string, rawValue: string, maxAgeDays = 30): void {
  if (typeof document === 'undefined') {
    return;
  }
  const maxAge = maxAgeDays * 24 * 60 * 60;
  document.cookie = `${cookieName(key)}=${encodeURIComponent(rawValue)}; Max-Age=${maxAge}; Path=/; SameSite=Lax`;
}

function removeCookie(key: string): void {
  if (typeof document === 'undefined') {
    return;
  }
  document.cookie = `${cookieName(key)}=; Max-Age=0; Path=/; SameSite=Lax`;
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

function encodeBase64Url(value: string): string {
  if (typeof btoa !== 'function') {
    throw new Error('base64 not supported');
  }
  const base64 = btoa(unescape(encodeURIComponent(value)));
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function decodeBase64Url(value: string): string {
  if (typeof atob !== 'function') {
    throw new Error('base64 not supported');
  }
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '==='.slice((normalized.length + 3) % 4);
  const decoded = atob(padded);
  return decodeURIComponent(escape(decoded));
}

export function saveOrganizerToken(slug: string, token: string): void {
  const key = organizerStorageKey(slug);
  writeLocalStorage(key, token);
  writeCookie(key, token, ORGANIZER_COOKIE_DAYS);
}

export function loadOrganizerToken(slug: string): string | null {
  const key = organizerStorageKey(slug);
  const local = readLocalStorage(key);
  if (local) {
    return local;
  }
  const cookie = readCookie(key);
  if (cookie) {
    writeLocalStorage(key, cookie);
    return cookie;
  }
  return null;
}

export function clearOrganizerToken(slug: string): void {
  const key = organizerStorageKey(slug);
  removeLocalStorage(key);
  removeCookie(key);
}

export function saveParticipantCredentials(slug: string, credentials: ParticipantCredentials): void {
  const key = participantStorageKey(slug);
  const payload = JSON.stringify(credentials);
  writeLocalStorage(key, payload);
  writeCookie(key, payload);
}

export function loadParticipantCredentials(slug: string): ParticipantCredentials | null {
  const key = participantStorageKey(slug);

  const local = readLocalStorage(key);
  if (local) {
    try {
      const parsed = JSON.parse(local) as ParticipantCredentials;
      if (parsed.participantId && parsed.editToken) {
        return parsed;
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
    const parsed = JSON.parse(cookie) as ParticipantCredentials;
    if (parsed.participantId && parsed.editToken) {
      writeLocalStorage(key, cookie);
      return parsed;
    }
  } catch {
    return null;
  }

  return null;
}

export function clearParticipantCredentials(slug: string): void {
  const key = participantStorageKey(slug);
  removeLocalStorage(key);
  removeCookie(key);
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

export function exportParticipantRecoveryCode(): string | null {
  const participantEvents = loadParticipantEvents();
  const organizerEvents = loadOrganizerEvents();
  const recoveryParticipantEvents: ParticipantRecoveryParticipantEventV1[] = [];
  for (const eventItem of participantEvents) {
    const credentials = loadParticipantCredentials(eventItem.slug);
    if (!credentials) {
      continue;
    }
    recoveryParticipantEvents.push({
      slug: eventItem.slug,
      title: eventItem.title,
      eventType: eventItem.eventType,
      shareUrl: eventItem.shareUrl,
      joinedAt: eventItem.joinedAt,
      updatedAt: eventItem.updatedAt,
      participantId: credentials.participantId,
      editToken: credentials.editToken
    });
  }
  const recoveryOrganizerEvents: ParticipantRecoveryOrganizerEventV1[] = [];
  for (const eventItem of organizerEvents) {
    const organizerToken = loadOrganizerToken(eventItem.slug);
    if (!organizerToken) {
      continue;
    }
    recoveryOrganizerEvents.push({
      slug: eventItem.slug,
      title: eventItem.title,
      eventType: eventItem.eventType,
      shareUrl: eventItem.shareUrl,
      createdAt: eventItem.createdAt,
      updatedAt: eventItem.updatedAt,
      organizerToken
    });
  }
  if (recoveryParticipantEvents.length === 0 && recoveryOrganizerEvents.length === 0) {
    return null;
  }
  const payload: ParticipantRecoveryPayloadV1 = {
    version: 1,
    generatedAt: new Date().toISOString(),
    participantEvents: recoveryParticipantEvents,
    organizerEvents: recoveryOrganizerEvents
  };
  return `wwm1_${encodeBase64Url(JSON.stringify(payload))}`;
}

export function importParticipantRecoveryCode(code: string): { restored: number; skipped: number } {
  const trimmed = code.trim();
  const encoded = trimmed.startsWith('wwm1_') ? trimmed.slice(5) : trimmed;
  if (!encoded) {
    throw new Error('invalid recovery code');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Url(encoded));
  } catch {
    throw new Error('invalid recovery code');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('invalid recovery code');
  }
  const payload = parsed as Partial<ParticipantRecoveryPayloadV1>;
  if (payload.version !== 1) {
    throw new Error('invalid recovery code');
  }
  const participantEvents = Array.isArray(payload.participantEvents)
    ? payload.participantEvents
    : Array.isArray(payload.events)
      ? payload.events
      : [];
  const organizerEvents = Array.isArray(payload.organizerEvents) ? payload.organizerEvents : [];
  if (participantEvents.length === 0 && organizerEvents.length === 0) {
    throw new Error('invalid recovery code');
  }
  let restored = 0;
  let skipped = 0;
  for (const rawEvent of participantEvents) {
    if (!rawEvent || typeof rawEvent !== 'object') {
      skipped += 1;
      continue;
    }
    const eventItem = rawEvent as ParticipantRecoveryParticipantEventV1;
    if (
      typeof eventItem.slug !== 'string' ||
      typeof eventItem.title !== 'string' ||
      (eventItem.eventType !== 'one_time' && eventItem.eventType !== 'recurring') ||
      typeof eventItem.shareUrl !== 'string' ||
      typeof eventItem.participantId !== 'string' ||
      typeof eventItem.editToken !== 'string'
    ) {
      skipped += 1;
      continue;
    }
    saveParticipantCredentials(eventItem.slug, {
      participantId: eventItem.participantId,
      editToken: eventItem.editToken
    });
    saveParticipantEvent({
      slug: eventItem.slug,
      title: eventItem.title,
      eventType: eventItem.eventType,
      shareUrl: eventItem.shareUrl,
      joinedAt: typeof eventItem.joinedAt === 'string' ? eventItem.joinedAt : undefined,
      force: true
    });
    restored += 1;
  }
  for (const rawEvent of organizerEvents) {
    if (!rawEvent || typeof rawEvent !== 'object') {
      skipped += 1;
      continue;
    }
    const eventItem = rawEvent as ParticipantRecoveryOrganizerEventV1;
    if (
      typeof eventItem.slug !== 'string' ||
      typeof eventItem.title !== 'string' ||
      (eventItem.eventType !== 'one_time' && eventItem.eventType !== 'recurring') ||
      typeof eventItem.shareUrl !== 'string' ||
      typeof eventItem.organizerToken !== 'string'
    ) {
      skipped += 1;
      continue;
    }
    saveOrganizerToken(eventItem.slug, eventItem.organizerToken);
    saveOrganizerEvent({
      slug: eventItem.slug,
      title: eventItem.title,
      eventType: eventItem.eventType,
      shareUrl: eventItem.shareUrl,
      createdAt: typeof eventItem.createdAt === 'string' ? eventItem.createdAt : undefined
    });
    restored += 1;
  }
  if (restored === 0) {
    throw new Error('invalid recovery code');
  }
  return { restored, skipped };
}
