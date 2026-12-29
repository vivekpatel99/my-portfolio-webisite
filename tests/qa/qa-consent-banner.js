import { COOKIE_CONSENT_KEY } from '../../src/lib/consent.js';
import { expect } from './qa-test.js';

export async function waitForConsentBannerEntrance(banner) {
  await expect.poll(() => banner.evaluate((el) => {
    const style = getComputedStyle(el);
    return Number(style.opacity) === 1 && (style.transform === 'none' || new DOMMatrixReadOnly(style.transform).m42 === 0);
  })).toBe(true);
}

/**
 * Store a consent choice before every document load of a page or context.
 * Playwright does not guarantee the order of init scripts, so a test that also
 * replaces localStorage methods must seed inside its own script instead.
 */
export const seedConsent = (target, { analytics = false } = {}) => target.addInitScript(
  ([key, value]) => localStorage.setItem(key, value),
  [COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics })],
);

/** Remove any stored choice before every document load, so reloads show the banner again. */
export const clearConsent = (target) => target.addInitScript((key) => localStorage.removeItem(key), COOKIE_CONSENT_KEY);
