export type TimezoneDetection = {
  timezone: string;
  detected: boolean;
  source: 'browser' | 'ip' | 'fallback';
};

function isValidIanaTimezone(value: string | null | undefined): value is string {
  if (!value) {
    return false;
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function detectTimezone(): TimezoneDetection {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimezone(tz)) {
      return { timezone: tz, detected: true, source: 'browser' };
    }
  } catch {
    // no-op
  }
  return { timezone: 'UTC', detected: false, source: 'fallback' };
}

export async function detectTimezoneWithFallback(): Promise<TimezoneDetection> {
  const browser = detectTimezone();
  if (browser.detected) {
    return browser;
  }

  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 2500);
    const response = await fetch('https://worldtimeapi.org/api/ip', { signal: controller.signal });
    window.clearTimeout(timeout);
    if (response.ok) {
      const payload = (await response.json()) as { timezone?: string };
      if (isValidIanaTimezone(payload.timezone)) {
        return { timezone: payload.timezone, detected: true, source: 'ip' };
      }
    }
  } catch {
    // no-op
  }
  return browser;
}
