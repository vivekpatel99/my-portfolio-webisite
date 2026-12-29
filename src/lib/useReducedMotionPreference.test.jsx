/**
 * @vitest-environment jsdom
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { prefersReducedMotion, useMediaQuery, useReducedMotionPreference } from './useReducedMotionPreference';

function installMatchMedia(initialMatches) {
  const listeners = new Set();
  const query = {
    matches: initialMatches,
    addEventListener: vi.fn((type, listener) => listeners.add(listener)),
    removeEventListener: vi.fn((type, listener) => listeners.delete(listener)),
  };
  window.matchMedia = vi.fn(() => query);
  return {
    query,
    listeners,
    setMatches(matches) {
      query.matches = matches;
      listeners.forEach((listener) => listener({ matches }));
    },
  };
}

// Pre-Safari-14 MediaQueryList: only the deprecated addListener/removeListener.
function installLegacyMatchMedia(initialMatches) {
  const listeners = new Set();
  const query = {
    matches: initialMatches,
    addListener: vi.fn((listener) => listeners.add(listener)),
    removeListener: vi.fn((listener) => listeners.delete(listener)),
  };
  window.matchMedia = vi.fn(() => query);
  return {
    query,
    listeners,
    setMatches(matches) {
      query.matches = matches;
      listeners.forEach((listener) => listener({ matches }));
    },
  };
}

describe('useReducedMotionPreference', () => {
  afterEach(() => {
    cleanup();
    delete window.matchMedia;
  });

  it('reads the current reduce preference', () => {
    installMatchMedia(true);
    const { result } = renderHook(() => useReducedMotionPreference());
    expect(result.current).toBe(true);
    expect(window.matchMedia).toHaveBeenCalledWith('(prefers-reduced-motion: reduce)');
  });

  it('re-renders a mounted component when the preference changes either way', () => {
    const media = installMatchMedia(false);
    const { result } = renderHook(() => useReducedMotionPreference());
    expect(result.current).toBe(false);

    act(() => media.setMatches(true));
    expect(result.current).toBe(true);

    act(() => media.setMatches(false));
    expect(result.current).toBe(false);
  });

  it('removes its listener on unmount', () => {
    const media = installMatchMedia(false);
    const { unmount } = renderHook(() => useReducedMotionPreference());
    expect(media.listeners.size).toBe(1);
    unmount();
    expect(media.listeners.size).toBe(0);
  });

  it('supports legacy MediaQueryList addListener/removeListener', () => {
    const media = installLegacyMatchMedia(true);
    const { result, unmount } = renderHook(() => useReducedMotionPreference());
    expect(result.current).toBe(true);
    expect(media.listeners.size).toBe(1);

    act(() => media.setMatches(false));
    expect(result.current).toBe(false);

    act(() => media.setMatches(true));
    expect(result.current).toBe(true);

    unmount();
    expect(media.query.removeListener).toHaveBeenCalledWith(media.query.addListener.mock.calls[0][0]);
    expect(media.listeners.size).toBe(0);
  });

  it('falls back to normal motion without matchMedia', () => {
    delete window.matchMedia;
    const { result } = renderHook(() => useReducedMotionPreference());
    expect(result.current).toBe(false);
  });
});

describe('useMediaQuery', () => {
  afterEach(() => {
    cleanup();
    delete window.matchMedia;
  });

  it('keeps one subscription across renders and moves it when the query changes', () => {
    const lists = {};
    window.matchMedia = vi.fn((media) => {
      const listeners = new Set();
      lists[media] ??= {
        matches: media === '(pointer: fine)',
        listeners,
        addEventListener: vi.fn((type, listener) => listeners.add(listener)),
        removeEventListener: vi.fn((type, listener) => listeners.delete(listener)),
      };
      return lists[media];
    });
    const { result, rerender, unmount } = renderHook((query) => useMediaQuery(query), { initialProps: '(pointer: fine)' });
    expect(result.current).toBe(true);
    rerender('(pointer: fine)');
    expect(lists['(pointer: fine)'].addEventListener).toHaveBeenCalledTimes(1);

    rerender('(pointer: coarse)');
    expect(result.current).toBe(false);
    expect(lists['(pointer: fine)'].listeners.size).toBe(0);
    expect(lists['(pointer: coarse)'].listeners.size).toBe(1);

    unmount();
    expect(lists['(pointer: coarse)'].listeners.size).toBe(0);
  });
});

describe('prefersReducedMotion', () => {
  afterEach(() => { delete window.matchMedia; });

  it('reads the current preference without subscribing', () => {
    const media = installMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    media.setMatches(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(media.query.addEventListener).not.toHaveBeenCalled();
    delete window.matchMedia;
    expect(prefersReducedMotion()).toBe(false);
  });
});
