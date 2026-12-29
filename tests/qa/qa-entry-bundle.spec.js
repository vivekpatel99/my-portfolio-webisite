import { seedConsent } from './qa-consent-banner.js';
import { expect, test } from './qa-test.js';
import { routeSeo } from '../../src/lib/seoConfig.js';

for (const reducedMotion of ['no-preference', 'reduce']) {
  test.describe(reducedMotion, () => {
    test.use({ contextOptions: { reducedMotion } });

    test.beforeEach(async ({ page }) => {
      expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
        .toBe(reducedMotion === 'reduce');
    });

    test('all route entrances remain visible without strict errors', async ({ page }) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
      await seedConsent(page);
      for (const route of [...Object.keys(routeSeo), '/not-a-route/']) {
        await page.goto(route, { timeout: 15_000 });
        await expect(page.locator('#main-content h1')).toBeVisible();
        await page.waitForFunction(() => [...document.querySelectorAll('#main-content img')].every(img => img.getAttribute('loading') === 'lazy' || img.complete));
        await page.evaluate(async () => { await document.fonts.ready; });
        // Settle the retained 0.5s entrance before checking opacity.
        await page.waitForTimeout(700);
        const geometry = await page.evaluate(() => ({
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          opacity: getComputedStyle(document.querySelector('#main-content')).opacity,
          brokenImages: [...document.querySelectorAll('#main-content img')].filter(img => img.complete && !img.naturalWidth).map(img => img.src),
        }));
        expect(geometry.overflow, route).toBe(false);
        expect(geometry.brokenImages, route).toEqual([]);
        expect(geometry.opacity, route).toBe('1');
      }
      expect(errors).toEqual([]);
    });

    test('consent, contact and gallery remain keyboard usable', async ({ page }) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto('/contact/');
      const consent = page.getByRole('dialog', { name: 'We value your privacy' });
      await expect(consent).toBeVisible();
      await consent.getByRole('button', { name: 'Options', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(consent.getByRole('checkbox', { name: /analytics/i })).toBeVisible();
      await consent.getByRole('button', { name: 'Save Preferences', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(consent).toBeHidden();
      const submit = page.locator('form[data-sensitive-telemetry] button[type="submit"]');
      await submit.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('alert').first()).toBeVisible();
      await page.goto('/project/ai-invoice-processing-automation/');
      const opener = page.locator('.case-gallery-open').first();
      await opener.focus();
      await page.keyboard.press('Enter');
      const gallery = page.getByRole('dialog', { name: 'Enlarged case study images' });
      await expect(gallery).toBeVisible();
      await expect.poll(() => gallery.locator('img').evaluateAll(images =>
        images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
      await page.keyboard.press('Escape');
      await expect(gallery).toBeHidden();
      await expect(opener).toBeFocused();
      expect(errors).toEqual([]);
    });
  });
}

test('contact and consent stay usable when the animation chunk cannot load', async ({ page }) => {
  await page.route('**/assets/motionFeatures-*.js', route => route.abort());
  await page.goto('/contact/');
  const consent = page.getByRole('dialog', { name: 'We value your privacy' });
  await expect(consent).toHaveCSS('opacity', '1');
  await expect(consent).toHaveCSS('transform', 'none');
  await consent.getByRole('button', { name: 'Options', exact: true }).click();
  await consent.getByRole('button', { name: 'Save Preferences', exact: true }).click();
  await expect(consent).toBeHidden();
  const entrance = page.locator('[data-page-entrance]');
  await expect(entrance).toHaveCSS('opacity', '1');
  await expect(entrance).toHaveCSS('transform', 'none');
  await expect(page.locator('[data-custom-cursor]')).toHaveCount(0);
  await page.locator('form[data-sensitive-telemetry] button[type="submit"]').click();
  await expect(page.getByRole('alert').first()).toBeVisible();
});
