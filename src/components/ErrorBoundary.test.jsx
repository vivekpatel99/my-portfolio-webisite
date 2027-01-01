/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from './ErrorBoundary';

const CrashingChild = () => {
  throw new Error('render failure');
};

describe('ErrorBoundary', () => {
  let originalPath;

  beforeEach(() => {
    originalPath = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState({}, '', originalPath);
    vi.restoreAllMocks();
  });

  it('renders children when no error is thrown', () => {
    render(
      <ErrorBoundary>
        <p>Healthy app</p>
      </ErrorBoundary>,
    );

    expect(screen.getByText('Healthy app')).toBeTruthy();
  });

  it.each([
    '/',
    '/contact/',
    '/design',
    '/project/ai-invoice-processing-automation/',
  ])('renders the English fallback without providers on %s', (pathname) => {
    window.history.replaceState({}, '', pathname);

    const { container } = render(
      <ErrorBoundary>
        <CrashingChild />
      </ErrorBoundary>,
    );

    expect(screen.getByText(/Something went wrong\./)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Back to home' });
    expect(link.getAttribute('href')).toBe('/');
    expect(container.firstElementChild?.getAttribute('lang')).toBe('en');
  });

  it.each([
    '/de',
    '/de/',
    '/de/contact/',
    '/de/services/data-extraction-automation-sprint/',
    '/de/unknown/nested/path',
  ])('renders the German fallback without providers on %s', (pathname) => {
    window.history.replaceState({}, '', pathname);

    const { container } = render(
      <ErrorBoundary>
        <CrashingChild />
      </ErrorBoundary>,
    );

    expect(screen.getByText(/Etwas ist schiefgelaufen\./)).toBeTruthy();
    const link = screen.getByRole('link', { name: 'Zur Startseite' });
    expect(link.getAttribute('href')).toBe('/de/');
    expect(container.firstElementChild?.getAttribute('lang')).toBe('de');
  });

  it('falls back safely to English when window.location is inaccessible', () => {
    const locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
    Object.defineProperty(window, 'location', {
      configurable: true,
      get() {
        throw new Error('location unavailable');
      },
    });

    try {
      const { container } = render(
        <ErrorBoundary>
          <CrashingChild />
        </ErrorBoundary>,
      );

      expect(screen.getByText(/Something went wrong\./)).toBeTruthy();
      expect(screen.getByRole('link', { name: 'Back to home' }).getAttribute('href')).toBe('/');
      expect(container.firstElementChild?.getAttribute('lang')).toBe('en');
    } finally {
      Object.defineProperty(window, 'location', locationDescriptor);
    }
  });
});
