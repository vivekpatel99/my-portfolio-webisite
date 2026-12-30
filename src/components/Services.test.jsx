/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { clickAllowsNavigation } from '@/test/clickAllowsNavigation';
import { cleanup, render, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import Services from './Services';
import { HOURLY_FROM_LABEL } from '@/config/pricing';
import { serviceOffers, serviceTimelineLabel } from '@/data/serviceOffers';

afterEach(cleanup);

const renderServices = () => {
  return render(
    <MemoryRouter>
      <Services />
    </MemoryRouter>
  );
};

const section = () => document.getElementById('services');
const cards = () => within(section()).getAllByRole('article');
const cardFor = (offer) =>
  within(section()).getByRole('article', { name: offer.title });

describe('Services offers', () => {
  it('renders exactly the three current offers as open cards with no toggle controls', () => {
    renderServices();
    expect(cards()).toHaveLength(3);
    expect(within(section()).queryAllByRole('button')).toHaveLength(0);
    expect(section().querySelector('[aria-expanded]')).toBeNull();
    serviceOffers.forEach((offer) => {
      expect(cardFor(offer)).toBeTruthy();
    });
  });

  it.each(serviceOffers.map((offer) => [offer.id, offer]))(
    'shows the title, one sentence, typical weeks, and rate for %s without a click',
    (_id, offer) => {
      renderServices();
      const card = cardFor(offer);
      const text = card.textContent;
      const sentence = offer.summary.split(/(?<=\.)\s+/)[0];

      expect(within(card).getByRole('heading', { level: 3, name: offer.title })).toBeTruthy();
      expect(text).toContain(sentence);
      expect(sentence).toMatch(/^[^.]+\.$/);
      expect(text).not.toContain(offer.summary.slice(sentence.length).trim());
      expect(text).toContain(serviceTimelineLabel(offer));
      expect(text).toContain(HOURLY_FROM_LABEL);
    },
  );

  it('renders titles white rather than greyed out', () => {
    renderServices();
    within(section()).getAllByRole('heading', { level: 3 }).forEach((heading) => {
      expect(heading.className).toContain('text-white');
      expect(heading.className).not.toMatch(/text-\[#9ca3af\]|text-\[#6b7280\]/);
    });
  });

  it('keeps in/out scope lists off the home cards and links each card to its detail page', () => {
    renderServices();
    serviceOffers.forEach((offer) => {
      const card = cardFor(offer);
      expect(card.textContent).not.toContain(offer.inScope[0]);
      expect(card.textContent).not.toContain(offer.outOfScope[0]);
      const link = within(card).getByRole('link', { name: /Scope details/i });
      expect(link.getAttribute('href')).toBe(`/services/${offer.id}`);
    });
    const linkNames = within(section())
      .getAllByRole('link', { name: /Scope details/i })
      .map((link) => link.textContent);
    expect(new Set(linkNames).size).toBe(3);
  });

  it('keeps card content readable alongside one native navigation link', () => {
    renderServices();
    serviceOffers.forEach((offer) => {
      const card = cardFor(offer);
      const link = within(card).getByRole('link', { name: `Scope details for ${offer.title.toLowerCase()} →` });
      expect(link.tagName).toBe('A');
      expect(link.contains(within(card).getByRole('heading', { level: 3 }))).toBe(false);
      expect(link.contains(card.querySelector('p'))).toBe(false);
      expect(link.contains(card.querySelector('dl'))).toBe(false);
      expect(link.hasAttribute('aria-label')).toBe(false);
      expect(link.textContent).toBe(`Scope details for ${offer.title.toLowerCase()} →`);
      expect(card.querySelectorAll('a')).toHaveLength(1);
      expect(link.querySelector('a, button, input, [tabindex]')).toBeNull();
      expect(clickAllowsNavigation(link, { button: 0, metaKey: true })).toBe(true);
      expect(clickAllowsNavigation(link, { button: 0, ctrlKey: true })).toBe(true);
    });
  });

  it('shows model development with optimization as part of the computer-vision offer', () => {
    renderServices();
    const cv = serviceOffers.find((offer) => offer.id === 'computer-vision-production-optimization');
    const text = cardFor(cv).textContent;
    expect(text).toMatch(/I build and fine-tune computer-vision models/);
    expect(text).toMatch(/optimization where needed/);
    expect(text).toContain('Timeline scoped per project');
    expect(text).not.toContain('Typically 1–2 weeks');
  });

  it('drops the old fixed-scope and ROI chips', () => {
    renderServices();
    expect(section().textContent).not.toMatch(/Fixed-scope builds|Automation ROI/i);
    expect(section().textContent).not.toMatch(/3,600|7,200|guaranteed ROI|30-day support/i);
  });

  it('renders SERVICE · OFFER craft markers on each card', () => {
    renderServices();
    cards().forEach((card, index) => {
      expect(card.textContent).toMatch(/SERVICE · OFFER/i);
      expect(card.textContent).toContain(String(index + 1).padStart(2, '0'));
    });
  });

  it('keeps each definition group limited to terms and descriptions', () => {
    renderServices();

    section().querySelectorAll('dl > div').forEach((group) => {
      const elementNames = Array.from(group.children, (child) => child.tagName);
      const nonWhitespaceText = Array.from(group.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
      const separator = group.querySelector('dt > span[aria-hidden="true"]');

      expect(elementNames).toEqual(['DT', 'DD']);
      expect(nonWhitespaceText).toHaveLength(0);
      expect(separator?.textContent).toBe(' · ');
      expect(separator?.className).toContain('tracking-[0.04em]');
    });
  });
});

describe('Service summary boundaries', () => {
  it.each([
    ['', ''],
    ['One sentence.', 'One sentence.'],
    ['No final punctuation', 'No final punctuation'],
    ['First sentence. Second sentence. Third sentence.', 'First sentence.'],
    ['First sentence.\nSecond sentence.', 'First sentence.'],
    ['First sentence.\r\n\tSecond sentence.', 'First sentence.'],
    ['A sentence\nacross lines. Next sentence.', 'A sentence\nacross lines.'],
    ['One sentence.   ', 'One sentence.'],
    ['Version 1.2 works. More details.', 'Version 1.2 works.'],
    ['No space.Next clause.', 'No space.Next clause.'],
    ['Question? Answer! Final sentence.', 'Question? Answer! Final sentence.'],
  ])('preserves the first sentence of %j', (summary, expected) => {
    const service = serviceOffers[0];
    const original = service.summary;
    try {
      service.summary = summary;
      renderServices();
      const article = cardFor(service);
      expect(article.querySelector('p').textContent).toBe(expected);
    } finally {
      service.summary = original;
    }
  });

});
