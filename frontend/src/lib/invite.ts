function normalizeTitle(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return raw.replace(/\s+/g, ' ').trim();
}

type InviteLabels = {
  inviteTitle: string;
  eventLabel: string;
  linkLabel: string;
  noAccount: string;
};

const DEFAULT_LABELS: InviteLabels = {
  inviteTitle: 'whenwemeet.io invite',
  eventLabel: 'Event',
  linkLabel: 'Link',
  noAccount: 'No account needed.'
};

export function buildInviteText(title: string | null | undefined, shareUrl: string, labels: InviteLabels = DEFAULT_LABELS): string {
  const cleanTitle = normalizeTitle(title);
  const cleanUrl = shareUrl.trim();

  if (cleanTitle) {
    return `${labels.inviteTitle}\n${labels.eventLabel}: ${cleanTitle}\n${labels.linkLabel}: ${cleanUrl}\n${labels.noAccount}`;
  }
  return `${labels.inviteTitle}\n${labels.linkLabel}: ${cleanUrl}\n${labels.noAccount}`;
}
