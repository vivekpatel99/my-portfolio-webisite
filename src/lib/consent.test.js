// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIE_CONSENT_KEY } from './consent.js';

const originalDescriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');

let storage;
let consent;

function installStorage({ setItem } = {}) {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: {
      clear: () => storage.clear(),
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      removeItem: (key) => storage.delete(key),
      setItem: setItem || ((key, value) => storage.set(key, String(value))),
    },
  });
}

function blockWrites(name = 'SecurityError') {
  installStorage({
    setItem: () => {
      throw new DOMException('Storage write blocked', name);
    },
  });
}

function blockStorageGetter() {
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    get() {
      throw new DOMException('Storage access denied', 'SecurityError');
    },
  });
}

beforeEach(async () => {
  vi.resetModules();
  storage = new Map();
  installStorage();
  consent = await import('./consent.js');
});

afterEach(() => {
  consent?.refreshCookieConsentFromStorage();
  vi.restoreAllMocks();
  if (originalDescriptor) {
    Object.defineProperty(window, 'localStorage', originalDescriptor);
  }
});

it('keeps the storage key that existing visitors already have', () => {
  expect(COOKIE_CONSENT_KEY).toBe('cookie_consent_preferences');
});

describe('saveCookieConsentPreferences', () => {
  it('persists normalized preferences when storage works', () => {
    expect(consent.saveCookieConsentPreferences({ analytics: true })).toEqual({ necessary: true, analytics: true });
    expect(JSON.parse(storage.get(COOKIE_CONSENT_KEY))).toEqual({ necessary: true, analytics: true });
    expect(consent.readAnalyticsConsent()).toBe(true);
  });

  it.each(['SecurityError', 'QuotaExceededError'])('retains the choice for the session when setItem throws %s', (name) => {
    blockWrites(name);

    expect(() => consent.saveCookieConsentPreferences({ analytics: false })).not.toThrow();
    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: false });
    expect(consent.readAnalyticsConsent()).toBe(false);
    expect(storage.has(COOKIE_CONSENT_KEY)).toBe(false);
  });

  it('retains the choice when the localStorage getter throws', () => {
    blockStorageGetter();

    expect(consent.saveCookieConsentPreferences({ analytics: true })).toEqual({ necessary: true, analytics: true });
    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: true });
    expect(consent.readAnalyticsConsent()).toBe(true);
  });

  it('lets a failed rejection override a stale stored acceptance', () => {
    storage.set(COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics: true }));
    blockWrites();

    consent.saveCookieConsentPreferences({ analytics: false });

    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: false });
    expect(consent.readAnalyticsConsent()).toBe(false);
    expect(JSON.parse(storage.get(COOKIE_CONSENT_KEY)).analytics).toBe(true);
  });

  it('lets a failed acceptance override a stale stored rejection', () => {
    storage.set(COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics: false }));
    blockWrites();

    consent.saveCookieConsentPreferences({ analytics: true });

    expect(consent.readAnalyticsConsent()).toBe(true);
  });

  it('uses the latest failed choice', () => {
    blockWrites();

    consent.saveCookieConsentPreferences({ analytics: true });
    consent.saveCookieConsentPreferences({ analytics: false });

    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: false });
  });

  it('enables analytics only for an explicit true', () => {
    blockWrites();

    for (const analytics of ['true', 1, {}, undefined, null]) {
      expect(consent.saveCookieConsentPreferences({ necessary: false, analytics })).toEqual({
        necessary: true,
        analytics: false,
      });
      expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: false });
    }
    expect(consent.saveCookieConsentPreferences(undefined)).toEqual({ necessary: true, analytics: false });
  });

  it('returns to stored reads after a later successful save', () => {
    blockWrites();
    consent.saveCookieConsentPreferences({ analytics: true });

    installStorage();
    consent.saveCookieConsentPreferences({ analytics: false });

    expect(JSON.parse(storage.get(COOKIE_CONSENT_KEY))).toEqual({ necessary: true, analytics: false });
    storage.set(COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics: true }));
    expect(consent.readAnalyticsConsent()).toBe(true);
  });
});

describe('readCookieConsentPreferences', () => {
  it('reflects storage written by another tab after a successful save', () => {
    consent.saveCookieConsentPreferences({ analytics: false });
    storage.set(COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics: true }));

    expect(consent.readAnalyticsConsent()).toBe(true);
  });

  it('returns null without a stored or retained choice', () => {
    expect(consent.readCookieConsentPreferences()).toBeNull();
    blockStorageGetter();
    expect(consent.readCookieConsentPreferences()).toBeNull();
    expect(consent.readAnalyticsConsent()).toBe(false);
  });
});

describe('cross-tab storage synchronization for unpersisted preferences', () => {
  it('clears an unpersisted acceptance when another tab revokes consent', () => {
    blockWrites();
    consent.saveCookieConsentPreferences({ analytics: true });
    expect(consent.readAnalyticsConsent()).toBe(true);

    const revoked = JSON.stringify({ necessary: true, analytics: false });
    storage.set(COOKIE_CONSENT_KEY, revoked);
    window.dispatchEvent(new StorageEvent('storage', { key: COOKIE_CONSENT_KEY, newValue: revoked }));

    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: false });
    expect(consent.readAnalyticsConsent()).toBe(false);
  });

  it('clears an unpersisted acceptance when another tab clears localStorage', () => {
    blockWrites();
    consent.saveCookieConsentPreferences({ analytics: true });
    expect(consent.readAnalyticsConsent()).toBe(true);

    storage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));

    expect(consent.readCookieConsentPreferences()).toBeNull();
    expect(consent.readAnalyticsConsent()).toBe(false);
  });

  it('refreshes before a bubble-phase storage reader registered ahead of the failed write', () => {
    const observed = [];
    const earlierReader = () => {
      observed.push(consent.readAnalyticsConsent());
    };
    window.addEventListener('storage', earlierReader);

    try {
      blockWrites();
      consent.saveCookieConsentPreferences({ analytics: true });
      expect(consent.readAnalyticsConsent()).toBe(true);

      const revoked = JSON.stringify({ necessary: true, analytics: false });
      storage.set(COOKIE_CONSENT_KEY, revoked);
      window.dispatchEvent(new StorageEvent('storage', { key: COOKIE_CONSENT_KEY, newValue: revoked }));

      expect(observed).toEqual([false]);
    } finally {
      window.removeEventListener('storage', earlierReader);
    }
  });

  it('preserves an unpersisted choice when an unrelated storage key changes', () => {
    blockWrites();
    consent.saveCookieConsentPreferences({ analytics: true });

    window.dispatchEvent(new StorageEvent('storage', { key: 'unrelated_key', newValue: '1' }));

    expect(consent.readCookieConsentPreferences()).toEqual({ necessary: true, analytics: true });
    expect(consent.readAnalyticsConsent()).toBe(true);

    storage.clear();
    window.dispatchEvent(new StorageEvent('storage', { key: null }));
    expect(consent.readAnalyticsConsent()).toBe(false);
  });

  it('listens only while a choice is unpersisted, without accumulating across failed writes or module resets', async () => {
    const active = [];
    const add = window.addEventListener.bind(window);
    const remove = window.removeEventListener.bind(window);
    const addSpy = vi.spyOn(window, 'addEventListener').mockImplementation((type, listener, options) => {
      if (type === 'storage') active.push({ listener, options });
      add(type, listener, options);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type, listener, options) => {
      const index = active.findIndex((entry) => type === 'storage' && entry.listener === listener && entry.options === options);
      if (index !== -1) active.splice(index, 1);
      remove(type, listener, options);
    });

    for (let load = 0; load < 3; load += 1) {
      vi.resetModules();
      consent = await import('./consent.js');
      installStorage();
      consent.saveCookieConsentPreferences({ analytics: true });
      expect(active).toHaveLength(0);

      blockWrites();
      consent.saveCookieConsentPreferences({ analytics: true });
      consent.saveCookieConsentPreferences({ analytics: false });
      consent.saveCookieConsentPreferences({ analytics: true });
      expect(active).toEqual([{ listener: expect.any(Function), options: true }]);

      consent.refreshCookieConsentFromStorage();
      expect(active).toHaveLength(0);

      consent.saveCookieConsentPreferences({ analytics: true });
      expect(active).toHaveLength(1);
      installStorage();
      consent.saveCookieConsentPreferences({ analytics: false });
      expect(active).toHaveLength(0);
    }

    expect(addSpy.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(6);
  });
});
