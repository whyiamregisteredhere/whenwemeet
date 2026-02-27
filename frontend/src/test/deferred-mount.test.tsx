import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DeferredMount } from '../components/DeferredMount';

type MockObserver = {
  observe: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  trigger: (isIntersecting: boolean) => void;
};

const originalIntersectionObserver = globalThis.IntersectionObserver;

function installMockIntersectionObserver(): MockObserver {
  const state: {
    callback: IntersectionObserverCallback | null;
    target: Element | null;
  } = {
    callback: null,
    target: null
  };

  const observe = vi.fn((target: Element) => {
    state.target = target;
  });
  const disconnect = vi.fn();

  class MockIO {
    constructor(callback: IntersectionObserverCallback) {
      state.callback = callback;
    }

    observe = observe;
    unobserve = vi.fn();
    disconnect = disconnect;
    takeRecords = vi.fn(() => []);
    root = null;
    rootMargin = '0px';
    thresholds = [0];
  }

  vi.stubGlobal('IntersectionObserver', MockIO);

  return {
    observe,
    disconnect,
    trigger(isIntersecting: boolean) {
      if (!state.callback || !state.target) {
        throw new Error('Observer callback was not registered');
      }
      const entry = {
        isIntersecting,
        intersectionRatio: isIntersecting ? 1 : 0,
        target: state.target
      } as IntersectionObserverEntry;
      state.callback([entry], {} as IntersectionObserver);
    }
  };
}

describe('DeferredMount', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    if (originalIntersectionObserver) {
      vi.stubGlobal('IntersectionObserver', originalIntersectionObserver);
    }
  });

  it('mounts children when the section intersects', () => {
    const mockObserver = installMockIntersectionObserver();

    render(
      <DeferredMount testId="lazy" placeholder={<p>Loading heavy section...</p>}>
        <p>Heavy content</p>
      </DeferredMount>
    );

    const host = screen.getByTestId('lazy');
    expect(mockObserver.observe).toHaveBeenCalledTimes(1);
    expect(host).toHaveAttribute('data-deferred-mounted', 'false');
    expect(screen.getByText('Loading heavy section...')).toBeInTheDocument();
    expect(screen.queryByText('Heavy content')).not.toBeInTheDocument();

    act(() => {
      mockObserver.trigger(true);
    });

    expect(host).toHaveAttribute('data-deferred-mounted', 'true');
    expect(screen.getByText('Heavy content')).toBeInTheDocument();
    expect(screen.queryByText('Loading heavy section...')).not.toBeInTheDocument();
    expect(mockObserver.disconnect).toHaveBeenCalled();
  });

  it('mounts immediately when IntersectionObserver is unavailable', () => {
    vi.unstubAllGlobals();
    // @ts-expect-error test-only override
    globalThis.IntersectionObserver = undefined;

    render(
      <DeferredMount testId="lazy-fallback" placeholder={<p>Loading heavy section...</p>}>
        <p>Heavy content</p>
      </DeferredMount>
    );

    expect(screen.getByTestId('lazy-fallback')).toHaveAttribute('data-deferred-mounted', 'true');
    expect(screen.getByText('Heavy content')).toBeInTheDocument();
    expect(screen.queryByText('Loading heavy section...')).not.toBeInTheDocument();
  });
});
