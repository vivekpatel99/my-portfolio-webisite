import { useCallback, useSyncExternalStore } from 'react';

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// Without matchMedia (prerender, very old engines) there is no preference to
// honor, so entrances keep normal motion, like Framer Motion's own fallback.
function getMediaQueryList(query) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(query);
}

function subscribeToMediaQuery(query, onChange) {
  const list = getMediaQueryList(query);
  if (!list) return () => {};
  if (typeof list.addEventListener === 'function') {
    list.addEventListener('change', onChange);
    return () => list.removeEventListener('change', onChange);
  }
  // Pre-Safari-14 MediaQueryList only has the deprecated listener API.
  list.addListener(onChange);
  return () => list.removeListener(onChange);
}

const matchesMediaQuery = (query) => getMediaQueryList(query)?.matches ?? false;
const getServerSnapshot = () => false;

export function useMediaQuery(query) {
  // A new subscribe function would resubscribe on every render.
  const subscribe = useCallback((onChange) => subscribeToMediaQuery(query, onChange), [query]);
  return useSyncExternalStore(subscribe, () => matchesMediaQuery(query), getServerSnapshot);
}

// For event handlers that need the current preference once, without a subscription.
export const prefersReducedMotion = () => matchesMediaQuery(REDUCED_MOTION_QUERY);

// Framer Motion 10's useReducedMotion reads the preference once per mount.
// This re-renders mounted components when the OS preference changes.
export function useReducedMotionPreference() {
  return useMediaQuery(REDUCED_MOTION_QUERY);
}
