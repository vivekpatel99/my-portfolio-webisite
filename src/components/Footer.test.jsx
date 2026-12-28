/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import Footer from './Footer.jsx';

describe('Footer Registration Strip', () => {
  afterEach(cleanup);

  it('does not show the FOOTER · SITE instruction', () => {
    const { container } = render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    expect(container.textContent).not.toContain('FOOTER ·');
    expect(container.querySelector('footer')?.id).toBe('site-footer');
    expect(screen.getByRole('link', { name: /privacy policy/i })).toBeTruthy();
  });

  it('has flat inline navigation links', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    const navLinks = ['HOME', 'SERVICES', 'PORTFOLIO', 'ABOUT', 'CONTACT ME'];
    for (const text of navLinks) {
      expect(screen.getByRole('link', { name: new RegExp(text, 'i') })).toBeTruthy();
    }
  });

  it('includes social links (GitHub, LinkedIn)', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /github/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /linkedin/i })).toBeTruthy();
  });

  it('shows legal links (privacy policy, cookie policy, manage consent)', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /privacy policy/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /cookie policy/i })).toBeTruthy();
    expect(screen.getByRole('button', { name: /manage consent/i })).toBeTruthy();
  });

  it('displays copyright notice with current year', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    const currentYear = new Date().getFullYear();
    expect(screen.getByText(new RegExp(`©.*${currentYear}.*VIVEK PATEL`, 'i'))).toBeTruthy();
  });

  it('includes ALL RIGHTS RESERVED text', () => {
    render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    expect(screen.getByText(/ALL RIGHTS RESERVED/i)).toBeTruthy();
  });

  it('omits overridden hex text and hover color classes from detection-text-action controls', () => {
    const { container } = render(
      <MemoryRouter>
        <Footer />
      </MemoryRouter>,
    );

    const actions = [...container.querySelectorAll('.detection-text-action')];
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) {
      const classes = [...action.classList];
      expect(classes.some((name) => /^text-\[#/.test(name))).toBe(false);
      expect(classes.some((name) => /^hover:text-\[#/.test(name))).toBe(false);
    }

    const copyright = screen.getByText(/ALL RIGHTS RESERVED/i);
    expect(copyright.classList.contains('text-[#9ca3af]')).toBe(true);
  });
});
