/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { renderWithMotion as render } from '@/test/renderWithMotion';
import { screen, waitFor, cleanup, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CookieConsentBanner from './CookieConsentBanner';
import { COOKIE_CONSENT_KEY } from '@/lib/consent';

const storage = new Map();

vi.mock('@/components/ui/use-toast', () => ({
  toast: vi.fn(),
}));

describe('CookieConsentBanner', () => {
  beforeEach(() => {
    cleanup();
    storage.clear();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        clear: () => storage.clear(),
        getItem: (key) => storage.get(key) || null,
        removeItem: (key) => storage.delete(key),
        setItem: (key, value) => storage.set(key, String(value)),
      },
    });
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('persists a reject choice when the close button is clicked', async () => {
    const user = userEvent.setup();
    const onConsent = vi.fn();
    const onHide = vi.fn();

    render(<CookieConsentBanner onConsent={onConsent} show onHide={onHide} />);

    await user.click(screen.getByRole('button', {
      name: /close cookie consent banner and reject optional cookies/i,
    }));

    expect(JSON.parse(window.localStorage.getItem(COOKIE_CONSENT_KEY))).toEqual({
      necessary: true,
      analytics: false,
    });
    expect(onConsent).not.toHaveBeenCalled();
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('sits under the header on small screens so hero CTAs stay free', () => {
    render(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: /we value your privacy/i });
    expect(screen.getByRole('heading', { level: 2, name: /we value your privacy/i })).toBeTruthy();
    const classes = dialog.className.split(/\s+/);
    expect(dialog.style.top).toBe('var(--site-header-height)');
    expect(classes).toContain('left-0');
    expect(classes).toContain('right-0');
    expect(classes).not.toContain('bottom-2');
    expect(classes).not.toContain('top-20');
  });

  it('keeps expanded settings reachable', async () => {
    const user = userEvent.setup();
    render(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);
    await user.click(screen.getByRole('button', { name: /options/i }));
    expect(screen.getByRole('button', { name: /save preferences/i })).toBeTruthy();
    expect(screen.getByLabelText(/analytics/i)).toBeTruthy();
  });

  it.each([/save preferences/i, /^accept/i, /^reject$/i, /close cookie consent banner/i])('collapses settings after %s closes the banner', (name) => {
    const { rerender } = render(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /options/i }));
    fireEvent.click(screen.getByRole('button', { name }));
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(<CookieConsentBanner onConsent={vi.fn()} show={false} onHide={vi.fn()} />);
    rerender(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /save preferences/i })).toBeNull();
  });

  it('moves focus to the manager when opened explicitly', async () => {
    const trigger = document.createElement('button');
    trigger.textContent = 'Manage Consent';
    document.body.appendChild(trigger);
    trigger.focus();

    render(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);

    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole('dialog', {
        name: /we value your privacy/i,
      }));
    });

    trigger.remove();
  });

  it.each([false, true])('keeps a saved analytics=%s decision hidden past the first-visit delay', (analytics) => {
    vi.useFakeTimers();
    try {
      storage.set(COOKIE_CONSENT_KEY, JSON.stringify({ necessary: true, analytics }));
      render(<CookieConsentBanner onConsent={vi.fn()} show={false} onHide={vi.fn()} />);
      expect(screen.queryByRole('dialog')).toBeNull();
      act(() => { vi.advanceTimersByTime(1500); });
      expect(screen.queryByRole('dialog')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels pending manager focus when dismissed and restores focus without scrolling', () => {
    const trigger = document.createElement('button');
    document.body.appendChild(trigger);
    trigger.focus();
    const restoreFocus = vi.spyOn(trigger, 'focus');
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42);
    const cancelFocus = vi.spyOn(window, 'cancelAnimationFrame');
    render(<CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^reject$/i }));
    expect(cancelFocus).toHaveBeenCalledWith(42);
    expect(restoreFocus).toHaveBeenCalledWith({ preventScroll: true });
    expect(document.activeElement).toBe(trigger);
    trigger.remove();
  });

  it('hides at once on first-visit Reject All', async () => {
    vi.useFakeTimers();
    const onHide = vi.fn();
    render(<CookieConsentBanner onConsent={vi.fn()} show={false} onHide={onHide} />);
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => vi.advanceTimersByTime(1500));
    expect(screen.getByRole('dialog', { name: /we value your privacy/i })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /^reject$/i }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onHide).toHaveBeenCalledTimes(1);
    expect(JSON.parse(window.localStorage.getItem(COOKIE_CONSENT_KEY))).toEqual({
      necessary: true,
      analytics: false,
    });
    vi.useRealTimers();
  });

  it('stacks the heading above controls below sm and preserves German labels and DOM order', () => {
    render(
      <MemoryRouter initialEntries={['/de/']}>
        <CookieConsentBanner onConsent={vi.fn()} show onHide={vi.fn()} />
      </MemoryRouter>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Ihre Privatsphäre ist uns wichtig' });
    const container = dialog.firstElementChild;
    const heading = screen.getByRole('heading', { level: 2, name: 'Ihre Privatsphäre ist uns wichtig' });
    const headingWrapper = heading.parentElement;

    const accept = screen.getByRole('button', { name: 'Akzeptieren' });
    const reject = screen.getByRole('button', { name: 'Ablehnen' });
    const options = screen.getByRole('button', { name: 'Optionen' });
    const close = screen.getByRole('button', {
      name: 'Cookie-Hinweis schließen und optionale Cookies ablehnen',
    });

    expect(container.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['flex', 'flex-wrap', 'sm:flex-nowrap', 'py-1', 'sm:py-4', 'gap-x-1.5', 'gap-y-1', 'sm:gap-6']),
    );
    expect(headingWrapper.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['basis-full', 'sm:basis-auto', 'grow', 'min-w-0']),
    );
    expect(heading.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['text-xs', 'sm:text-sm', 'leading-tight', 'sm:leading-normal', 'sm:mb-1.5']),
    );
    expect(heading.className.split(/\s+/)).not.toContain('mb-1');

    const controlsRow = accept.parentElement;
    expect(controlsRow.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['flex', 'flex-row', 'flex-wrap', 'sm:flex-nowrap', 'gap-1.5', 'sm:gap-2']),
    );
    expect(close.className.split(/\s+/)).toEqual(
      expect.arrayContaining(['detection-utility', 'shrink-0', 'ml-auto', 'sm:ml-0', 'w-11', 'h-11']),
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons).toEqual([accept, reject, options, close]);
  });
});
