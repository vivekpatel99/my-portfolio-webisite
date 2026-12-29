import { createRequire } from 'node:module';
import { seedConsent } from './qa-consent-banner.js';
import { test, expect } from './qa-test.js';

const rules = ['heading-order', 'landmark-complementary-is-top-level', 'definition-list'];
const axePath = process.env.QA_AXE_PATH || createRequire(import.meta.url).resolve('axe-core/axe.min.js');
const chipTexts = ['engineer · 0.99', 'ID 001 · TRACKED', 'REC'];

for (const route of ['/', '/case-studies/', '/contact/']) {
  test(`semantic accessibility ${route}`, async ({ page }, testInfo) => {
    await seedConsent(page);
    await page.addInitScript(() => {
      let seed = 259;
      Math.random = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
    });
    await page.goto(route);
    // Both static HTML and the lazy fallback have an h1. Wait for the live
    // contact form so the heading tree cannot be replaced during the axe scan.
    if (route === '/contact/') await expect(page.locator('#main-content form')).toBeVisible();
    await expect(page.locator('h1')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    await page.addScriptTag({ path: axePath });
    const audit = () => page.evaluate(async (ruleIds) => {
      const result = await window.axe.run(document, { runOnly: { type: 'rule', values: ruleIds } });
      return {
        violations: result.violations.map(({ id, nodes }) => ({ id, targets: nodes.map(({ target }) => target) })),
        incomplete: result.incomplete.map(({ id }) => id),
      };
    }, rules);
    const closed = await audit();
    expect(closed.violations).toEqual([]);
    expect(closed.incomplete).toEqual([]);
    const logo = page.locator('header a[href="/"]').first();
    await expect(logo).toHaveAttribute('aria-label', /home/i);
    await logo.focus();
    await expect(logo).toBeFocused();
    if (route === '/') {
      // Decorative chips are hidden by an ancestor (Hero portrait frame). The accessibility
      // tree is the check; aria-hidden on the text node itself is not required.
      const accessibility = await page.locator('body').ariaSnapshot();
      for (const text of chipTexts) expect(accessibility.includes(text), text).toBe(false);
    }
    await page.getByRole('button', { name: 'Manage Consent', exact: true }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'We value your privacy' });
    await expect(dialog).toBeVisible();
    const open = await audit();
    expect(open.violations).toEqual([]);
    expect(open.incomplete).toEqual([]);
    await dialog.getByRole('button', { name: 'Reject', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Manage Consent', exact: true })).toBeFocused();
    if (testInfo.project.use.viewport.width === 390) {
      await page.getByRole('button', { name: 'Toggle navigation menu' }).focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
      await expect(drawer).toBeVisible();
      await expect(drawer.locator('a[href="/"]')).toHaveAttribute('aria-label', /home/i);
      await page.keyboard.press('Escape');
      await expect(drawer).toHaveCount(0);
    }
    const settledTargets = route === '/' ? ['section[data-hero-motion]', '#services', '#portfolio']
      : route === '/case-studies/' ? ['article.card >> nth=0'] : ['.aside'];
    for (const selector of settledTargets) {
      const target = page.locator(selector);
      await target.scrollIntoViewIfNeeded();
      await expect.poll(() => target.locator('img').evaluateAll((images) => (
        images.every((image) => image.complete && image.naturalWidth > 0)
      ))).toBe(true);
      await target.locator('img').evaluateAll((images) => Promise.all(images.map(async (image) => {
        try {
          await image.decode();
        } catch (error) {
          if (error?.name !== 'EncodingError') throw error;
          await image.decode();
        }
      })));
      await expect(target).toHaveCSS('opacity', '1');
      await expect.poll(() => target.evaluate((element) => {
        const animator = element.closest('[data-section-animator]');
        if (!animator) return 0;
        const transform = getComputedStyle(animator).transform;
        return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
      })).toBe(0);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await logo.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => {
      try { return new URL(page.url()).pathname; } catch { return ''; }
    }).toBe('/');
    await expect(page.locator('section[data-hero-motion]')).toBeVisible();
    await page.waitForLoadState('networkidle');
    if (testInfo.project.use.viewport.width === 390) {
      await page.goto(route);
      await page.getByRole('button', { name: 'Toggle navigation menu' }).focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Navigation menu' });
      const drawerHome = drawer.getByRole('link', { name: /home/i, exact: false }).first();
      await drawerHome.focus();
      await page.keyboard.press('Enter');
      await expect.poll(() => {
        try { return new URL(page.url()).pathname; } catch { return ''; }
      }).toBe('/');
      await expect(drawer).toHaveCount(0);
      await expect(page.locator('section[data-hero-motion]')).toBeVisible();
      await page.waitForLoadState('networkidle');
    }
  });
}
