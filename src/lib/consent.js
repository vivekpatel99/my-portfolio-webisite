export const COOKIE_CONSENT_KEY = 'cookie_consent_preferences';

export const DEFAULT_COOKIE_CONSENT_PREFERENCES = {
  necessary: true,
  analytics: false,
};

let unpersistedPreferences = null;
let analyticsConsentRevision = 0;

// A rejected choice invalidates work begun under an earlier acceptance, even
// when consent is granted again before the request finishes.
export const readAnalyticsConsentRevision = () => analyticsConsentRevision;

function handleConsentStorageChange(event) {
  if (event.key === null || event.key === COOKIE_CONSENT_KEY) refreshCookieConsentFromStorage();
}

// A storage change from another tab supersedes a choice retained after a
// failed local write. Subsequent reads must observe that tab's stored choice.
export function refreshCookieConsentFromStorage() {
  if (!unpersistedPreferences) return;
  unpersistedPreferences = null;
  window.removeEventListener('storage', handleConsentStorageChange, true);
}

function normalizePreferences(preferences) {
  return {
    necessary: true,
    analytics: preferences?.analytics === true,
  };
}

export function readCookieConsentPreferences() {
  if (typeof window === 'undefined') {
    return null;
  }

  if (unpersistedPreferences) {
    return { ...unpersistedPreferences };
  }

  try {
    const savedPrefs = window.localStorage.getItem(COOKIE_CONSENT_KEY);
    if (!savedPrefs) {
      return null;
    }

    return normalizePreferences(JSON.parse(savedPrefs));
  } catch {
    return null;
  }
}

export function readAnalyticsConsent() {
  return readCookieConsentPreferences()?.analytics === true;
}

export function saveCookieConsentPreferences(preferences) {
  if (typeof window === 'undefined') {
    return DEFAULT_COOKIE_CONSENT_PREFERENCES;
  }

  const safePreferences = normalizePreferences(preferences);
  if (!safePreferences.analytics) analyticsConsentRevision += 1;

  try {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, JSON.stringify(safePreferences));
    refreshCookieConsentFromStorage();
  } catch {
    // Listen only while a choice is retained. Capture runs before every reader's
    // bubble-phase listener, including those registered earlier.
    if (!unpersistedPreferences) window.addEventListener('storage', handleConsentStorageChange, true);
    unpersistedPreferences = safePreferences;
  }

  return { ...safePreferences };
}
