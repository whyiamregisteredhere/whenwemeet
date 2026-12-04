import { useCallback, useEffect, useRef } from 'react';

declare global {
  interface Window {
    turnstile?: {
      render: (container: Element | string, options: Record<string, unknown>) => string;
      execute: (widgetId: string) => void;
      reset?: (widgetId: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

const TURNSTILE_SCRIPT_ID = 'whenwemeet-turnstile-script';
const TURNSTILE_SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

let turnstileLoadPromise: Promise<void> | null = null;

function getTurnstileSiteKey(): string {
  return typeof import.meta !== 'undefined' ? String(import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim() : '';
}

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Turnstile is unavailable on the server.'));
  }
  if (window.turnstile) {
    return Promise.resolve();
  }
  if (turnstileLoadPromise) {
    return turnstileLoadPromise;
  }

  turnstileLoadPromise = new Promise((resolve, reject) => {
    const existing = document.getElementById(TURNSTILE_SCRIPT_ID) as HTMLScriptElement | null;
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile failed to load.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.id = TURNSTILE_SCRIPT_ID;
    script.src = TURNSTILE_SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Turnstile failed to load.'));
    document.head.appendChild(script);
  });

  return turnstileLoadPromise;
}

export function useTurnstile(action: string) {
  const siteKey = getTurnstileSiteKey();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const widgetActionRef = useRef<string>('');
  const resolveRef = useRef<((token: string) => void) | null>(null);
  const rejectRef = useRef<((error: Error) => void) | null>(null);

  useEffect(() => {
    return () => {
      if (widgetIdRef.current && window.turnstile?.remove) {
        window.turnstile.remove(widgetIdRef.current);
      }
      widgetIdRef.current = null;
      widgetActionRef.current = '';
      if (containerRef.current?.parentNode) {
        containerRef.current.parentNode.removeChild(containerRef.current);
      }
      containerRef.current = null;
    };
  }, []);

  const ensureWidget = useCallback(async (): Promise<string | null> => {
    if (!siteKey) {
      return null;
    }
    await loadTurnstileScript();
    if (!window.turnstile) {
      throw new Error('Turnstile failed to initialize.');
    }
    if (!containerRef.current) {
      const container = document.createElement('div');
      container.setAttribute('aria-hidden', 'true');
      container.style.position = 'fixed';
      container.style.left = '-9999px';
      container.style.bottom = '0';
      container.style.width = '1px';
      container.style.height = '1px';
      document.body.appendChild(container);
      containerRef.current = container;
    }
    if (widgetIdRef.current && widgetActionRef.current === action) {
      return widgetIdRef.current;
    }
    if (widgetIdRef.current && window.turnstile.remove) {
      window.turnstile.remove(widgetIdRef.current);
      widgetIdRef.current = null;
    }
    widgetActionRef.current = action;
    widgetIdRef.current = window.turnstile.render(containerRef.current, {
      sitekey: siteKey,
      action,
      execution: 'execute',
      appearance: 'interaction-only',
      theme: 'auto',
      callback: (token: string) => {
        resolveRef.current?.(token);
        resolveRef.current = null;
        rejectRef.current = null;
        if (widgetIdRef.current && window.turnstile?.reset) {
          window.turnstile.reset(widgetIdRef.current);
        }
      },
      'error-callback': () => {
        rejectRef.current?.(new Error('Turnstile challenge failed.'));
        resolveRef.current = null;
        rejectRef.current = null;
      },
      'expired-callback': () => {
        rejectRef.current?.(new Error('Turnstile challenge expired.'));
        resolveRef.current = null;
        rejectRef.current = null;
      },
      'timeout-callback': () => {
        rejectRef.current?.(new Error('Turnstile challenge timed out.'));
        resolveRef.current = null;
        rejectRef.current = null;
      }
    });
    return widgetIdRef.current;
  }, [action, siteKey]);

  const runChallenge = useCallback(async (): Promise<string | undefined> => {
    if (!siteKey) {
      return undefined;
    }
    const widgetId = await ensureWidget();
    if (!widgetId || !window.turnstile) {
      throw new Error('Turnstile is unavailable.');
    }
    return new Promise<string>((resolve, reject) => {
      resolveRef.current = resolve;
      rejectRef.current = reject;
      try {
        window.turnstile?.execute(widgetId);
      } catch (error) {
        resolveRef.current = null;
        rejectRef.current = null;
        reject(error instanceof Error ? error : new Error('Turnstile failed to execute.'));
      }
    });
  }, [ensureWidget, siteKey]);

  return {
    enabled: siteKey !== '',
    runChallenge
  };
}
