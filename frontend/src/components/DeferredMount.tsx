import { ReactNode, useEffect, useRef, useState } from 'react';

type DeferredMountProps = {
  children: ReactNode;
  placeholder?: ReactNode;
  className?: string;
  testId?: string;
  rootMargin?: string;
  minHeight?: number;
  threshold?: number;
  disabled?: boolean;
};

export function DeferredMount({
  children,
  placeholder,
  className,
  testId,
  rootMargin = '360px 0px',
  minHeight = 280,
  threshold = 0,
  disabled = false
}: DeferredMountProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(disabled);

  useEffect(() => {
    if (mounted || disabled) {
      return;
    }

    const host = hostRef.current;
    if (!host) {
      return;
    }

    if (typeof IntersectionObserver === 'undefined') {
      setMounted(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting || entry.intersectionRatio > 0)) {
          setMounted(true);
          observer.disconnect();
        }
      },
      {
        root: null,
        rootMargin,
        threshold
      }
    );

    observer.observe(host);
    return () => observer.disconnect();
  }, [disabled, mounted, rootMargin, threshold]);

  return (
    <div ref={hostRef} className={className} data-testid={testId} data-deferred-mounted={mounted ? 'true' : 'false'}>
      {mounted
        ? children
        : (placeholder ?? (
            <div
              aria-hidden="true"
              style={{ minHeight }}
              className="rounded-xl border border-emerald-100 bg-canvas/40"
            />
          ))}
    </div>
  );
}
