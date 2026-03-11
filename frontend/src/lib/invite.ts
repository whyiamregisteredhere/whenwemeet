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
  summaryLabel?: string;
  summaryItems?: string[];
  summaryEmpty?: string;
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
  const lines = [labels.inviteTitle];

  if (cleanTitle) {
    lines.push(`${labels.eventLabel}: ${cleanTitle}`);
  }
  lines.push(`${labels.linkLabel}: ${cleanUrl}`);
  lines.push(labels.noAccount);

  if (labels.summaryLabel && labels.summaryItems && labels.summaryItems.length > 0) {
    lines.push(`${labels.summaryLabel}:`);
    for (const item of labels.summaryItems) {
      lines.push(`- ${item}`);
    }
  } else if (labels.summaryEmpty) {
    lines.push(labels.summaryEmpty);
  }

  return lines.join('\n');
}
