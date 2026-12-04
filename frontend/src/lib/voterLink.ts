import { saveParticipantCredentials, type ParticipantCredentials } from './sessionStore';

// A voter's private link: the credentials travel in the URL fragment, which browsers never send to the server.
export function buildVoterLink(origin: string, slug: string, credentials: ParticipantCredentials): string | null {
  if (!credentials.editToken) {
    return null;
  }
  const hash = new URLSearchParams({ voter: credentials.participantId, key: credentials.editToken });
  return `${origin}/e/${encodeURIComponent(slug)}#${hash.toString()}`;
}

// Opening that link on another device stores the credentials there and strips them from the address bar.
export function consumeVoterLink(slug: string): boolean {
  if (typeof window === 'undefined' || !slug) {
    return false;
  }
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const participantId = params.get('voter')?.trim();
  const editToken = params.get('key')?.trim();
  if (!participantId || !editToken) {
    return false;
  }
  saveParticipantCredentials(slug, { participantId, editToken });
  window.history.replaceState(window.history.state, document.title, window.location.pathname + window.location.search);
  return true;
}
