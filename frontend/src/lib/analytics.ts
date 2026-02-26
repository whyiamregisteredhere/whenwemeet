type AnalyticsEventParams = Record<string, string | number | boolean>;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

const analyticsEnabled = import.meta.env.VITE_ANALYTICS_ENABLED === 'true';
const measurementId = (import.meta.env.VITE_GA_MEASUREMENT_ID || '').trim();
const respectDnt = import.meta.env.VITE_ANALYTICS_RESPECT_DNT !== 'false';
const dualWriteLegacyEvents = import.meta.env.VITE_ANALYTICS_DUAL_WRITE !== 'false';

const LEGACY_EVENT_ALIAS_BY_CANONICAL: Record<string, string> = {
  poll_created: 'event_created',
  poll_shared: 'share_action',
  poll_opened: 'event_page_opened',
  availability_submitted: 'availability_saved',
  poll_completed: 'event_locked',
};

let initialized = false;

function dntEnabled(): boolean {
  if (!respectDnt || typeof navigator === 'undefined') {
    return false;
  }
  const doNotTrack = navigator.doNotTrack ?? (window as Window & { doNotTrack?: string }).doNotTrack;
  return doNotTrack === '1' || doNotTrack === 'yes';
}

function canTrack(): boolean {
  return analyticsEnabled && measurementId.length > 0 && !dntEnabled();
}

export function initAnalytics(): void {
  if (initialized || typeof document === 'undefined' || !canTrack()) {
    return;
  }

  if (window.gtag) {
    window.gtag('config', measurementId, {
      send_page_view: false,
      anonymize_ip: true
    });
    initialized = true;
    return;
  }

  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`;
  document.head.appendChild(script);

  window.dataLayer = window.dataLayer || [];
  window.gtag = (...args: unknown[]) => {
    window.dataLayer?.push(args);
  };
  window.gtag('js', new Date());
  window.gtag('config', measurementId, {
    send_page_view: false,
    anonymize_ip: true
  });
  initialized = true;
}

export function trackPageView(path: string): void {
  if (!initialized) {
    initAnalytics();
  }
  if (!initialized || !window.gtag) {
    return;
  }
  window.gtag('event', 'page_view', {
    page_path: path,
    page_title: document.title,
    page_location: window.location.href
  });
}

export function trackEvent(name: string, params: AnalyticsEventParams = {}): void {
  if (!initialized) {
    initAnalytics();
  }
  if (!initialized || !window.gtag) {
    return;
  }
  window.gtag('event', name, params);

  if (!dualWriteLegacyEvents) {
    return;
  }
  const legacyAlias = LEGACY_EVENT_ALIAS_BY_CANONICAL[name];
  if (!legacyAlias || legacyAlias === name) {
    return;
  }
  window.gtag('event', legacyAlias, params);
}

function statusBucketFromError(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err || '');
  const statusMatch = message.match(/\b(\d{3})\b/);
  if (statusMatch) {
    const status = Number.parseInt(statusMatch[1], 10);
    if (status >= 500) {
      return '5xx';
    }
    if (status >= 400) {
      return '4xx';
    }
    if (status >= 300) {
      return '3xx';
    }
    return 'other';
  }
  const lowered = message.toLowerCase();
  if (lowered.includes('unauthorized') || lowered.includes('not found') || lowered.includes('invalid') || lowered.includes('required')) {
    return '4xx';
  }
  return 'unknown';
}

export function trackApiError(endpoint: string, err: unknown): void {
  trackEvent('api_error', {
    endpoint,
    status_bucket: statusBucketFromError(err),
  });
}
