import { seedConsent } from './qa-consent-banner.js';
import { test, expect } from './qa-test.js';

const articleRoute = '/project/ai-invoice-processing-automation/';
const routes = ['/', articleRoute, '/case-studies/', '/contact/', '/legal/', '/data-policy/'];

function measureTypography() {
  const lines = (element) => {
    const groups = new Map();
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      for (let offset = 0; offset < node.textContent.length; offset += 1) {
        const range = document.createRange();
        range.setStart(node, offset);
        range.setEnd(node, offset + 1);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const top = Math.round(rect.top);
        groups.set(top, (groups.get(top) || '') + node.textContent[offset]);
      }
    }
    return [...groups.values()].map((text) => text.trim()).filter(Boolean);
  };
  const measurements = (selector) => [...document.querySelectorAll(selector)].map((element) => {
    const lineTexts = lines(element);
    return {
      text: element.textContent.trim(),
      fontSize: parseFloat(getComputedStyle(element).fontSize),
      lines: lineTexts,
      average: lineTexts.reduce((total, text) => total + text.length, 0) / lineTexts.length,
    };
  });
  return {
    overflow: document.documentElement.scrollWidth > innerWidth,
    paragraphs: measurements('.case-study-sections p, #cta .body'),
    summary: measurements('.case-study-summary'),
    rates: measurements('#cta .rate strong'),
    headings: measurements('h1, h2, h3').filter(({ text }) => text.split(/\s+/).length > 1),
    punctuation: document.body.innerText.match(/.{0,30}(?:"|\.{3}).{0,30}/g) || [],
    placeholder: document.querySelector('textarea')?.placeholder,
  };
}

for (const route of routes) {
  test(`reading typography ${route}`, async ({ page }, testInfo) => {
    const width = testInfo.project.use.viewport.width;
    test.skip(route !== '/' && ![390, 1440].includes(width) && !(route === articleRoute && width === 1024), 'Additional widths cover the rate strip and desktop article measure.');
    await seedConsent(page);
    await page.addInitScript(() => {
      let seed = 260;
      Math.random = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
    });
    await page.goto(route);
    // Wait out the lazy-route fallback h1 so the reading measure sees one page heading.
    await expect(page.getByRole('heading', { name: 'Loading page', exact: true })).toHaveCount(0);
    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const entrance = page.locator('[data-page-entrance]').first();
    if (await entrance.count()) {
      await expect(entrance).toHaveCSS('opacity', '1');
      await expect.poll(() => entrance.evaluate((element) => {
        const transform = getComputedStyle(element).transform;
        return !transform || transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
      })).toBe(0);
    }
    if (route === '/') {
      await page.locator('#cta').scrollIntoViewIfNeeded();
      await expect.poll(() => page.locator('#cta').evaluate((element) => {
        const animator = element.closest('[data-section-animator]');
        const transform = animator && getComputedStyle(animator).transform;
        return !transform || transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
      })).toBe(0);
    }
    const measured = await page.evaluate(measureTypography);
    expect(measured.overflow).toBe(false);
    if (width >= 1024) {
      for (const paragraph of measured.paragraphs.filter(({ lines }) => lines.length > 1)) {
        expect(paragraph.average, paragraph.text).toBeLessThanOrEqual(75);
      }
      if (route === articleRoute) {
        expect(measured.paragraphs[0].fontSize).toBeGreaterThanOrEqual(measured.summary[0].fontSize);
      }
    }
    for (const rate of measured.rates) expect(rate.lines, rate.text).toHaveLength(1);
    if ([390, 1440].includes(width)) {
      for (const heading of measured.headings.filter(({ lines }) => lines.length > 1)) {
        expect(heading.lines.at(-1).split(/\s+/).length, heading.text).toBeGreaterThan(1);
      }
    }
    if (['/', '/contact/', '/legal/', '/data-policy/'].includes(route)) {
      expect(measured.punctuation).toEqual([]);
      if (measured.placeholder) expect(measured.placeholder).not.toMatch(/"|\.{3}/);
    }
    if (route === '/' && [390, 1440].includes(width)) {
      const estimate = page.locator('#cta a[href="/contact/"]');
      await estimate.focus();
      await expect(estimate).toBeFocused();
      await expect.poll(() => estimate.evaluate((element) => getComputedStyle(element).outlineStyle)).toBe('solid');
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(/\/contact\/$/);
      await expect(page.getByRole('heading', { name: 'Loading page', exact: true })).toHaveCount(0);
      await expect(page.locator('h1')).toHaveCount(1);
      await expect(page.locator('h1')).toBeVisible();
    }
    if (route === articleRoute && [390, 1440].includes(width)) {
      const opener = page.getByRole('button', { name: /^Enlarge image:/ });
      await opener.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(opener).toBeFocused();
    }
  });
}
