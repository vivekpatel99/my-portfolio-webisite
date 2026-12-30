import { COOKIE_CONSENT_KEY } from '../../src/lib/consent.js';
import { clearConsent, seedConsent, waitForConsentBannerEntrance } from './qa-consent-banner.js';
import { test, expect } from './qa-test.js';

const dialog = (page) => page.getByRole('dialog', { name: /we value your privacy/i });
const saveButton = (page) => dialog(page).getByRole('button', { name: 'Save Preferences', exact: true });
const settle = (page) => page.waitForTimeout(350);
const readAnchor = (page) => page.locator('main p').first().evaluate((el) => ({
  top: el.getBoundingClientRect().top,
  y: scrollY,
  spacerHeight: document.querySelector('[data-testid="cookie-consent-spacer"]').getBoundingClientRect().height,
}));
async function attach(testInfo, name, value) {
  await testInfo.attach(name, { body: JSON.stringify(value, null, 2), contentType: 'application/json' });
}

for (const width of [390, 1280]) {
  for (const motion of ['no-preference', 'reduce']) {
    test(`shallow delayed arrival ${width} ${motion}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto('/');
      await page.waitForFunction(() => Boolean(
        document.querySelector('[data-testid="cookie-consent-spacer"]')
        && document.querySelector('main p'),
      ));
      await page.evaluate(() => new Promise((resolve) => {
        window.setTimeout(() => {
          window.scrollTo({ top: 50, behavior: 'instant' });
          resolve();
        }, 20);
      }));
      await expect(dialog(page)).toBeHidden();
      const before = await readAnchor(page);
      await dialog(page).waitFor();
      await page.waitForTimeout(1700);
      const after = await readAnchor(page);
      await attach(testInfo, 'shallow-arrival', { before, after });
      expect(before.y).toBe(50);
      expect(after.spacerHeight).toBeGreaterThan(0);
      expect(Math.abs(after.top - before.top), JSON.stringify({ before, after })).toBeLessThanOrEqual(2);
    });

    test(`shallow consent changes and top clamp ${width} ${motion}`, async ({ page }, testInfo) => {
      await seedConsent(page);
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: motion });
      await page.goto('/');
      await page.waitForFunction(() => Boolean(
        document.querySelector('[data-testid="cookie-consent-spacer"]')
        && document.querySelector('main p'),
      ));
      await page.evaluate(() => new Promise((resolve) => window.setTimeout(resolve, 50)));
      const states = [];
      for (const depth of [100, 50, 0]) {
        await page.evaluate(() => window.dispatchEvent(new Event('manage-cookies')));
        await dialog(page).waitFor();
        await settle(page);
        await page.evaluate((depth) => window.scrollTo({ top: depth, behavior: 'instant' }), depth);
        await settle(page);
        for (const action of ['options', 'collapse', 'reject']) {
          const before = await readAnchor(page);
          await dialog(page).getByRole('button', { name: action === 'reject' ? 'Reject' : 'Options', exact: true }).click();
          await settle(page);
          const after = await readAnchor(page);
          const delta = after.spacerHeight - before.spacerHeight;
          const expectedY = before.y > 0 ? Math.max(0, before.y + delta) : 0;
          const expectedTop = before.top + delta - (expectedY - before.y);
          states.push({ depth, action, before, after, expectedY, expectedTop });
          // A no-op control would leave the geometry checks below trivially true.
          await expect(dialog(page)).toBeVisible({ visible: action !== 'reject' });
          await expect(saveButton(page)).toBeVisible({ visible: action === 'options' });
          if (action === 'options') expect(delta, JSON.stringify(states)).toBeGreaterThan(0);
          else expect(delta, JSON.stringify(states)).toBeLessThan(0);
          if (action === 'reject') expect(after.spacerHeight).toBe(0);
          expect(Math.abs(after.y - expectedY), JSON.stringify(states)).toBeLessThanOrEqual(2);
          expect(Math.abs(after.top - expectedTop), JSON.stringify(states)).toBeLessThanOrEqual(2);
        }
      }
      await attach(testInfo, 'shallow-changes', states);
    });
  }
}

for (const route of ['/', '/contact/', '/case-studies/', '/project/ai-invoice-processing-automation/']) {
  for (const motion of ['no-preference', 'reduce']) {
    test(`header gap and top reservation ${route} ${motion}`, async ({ page }, testInfo) => {
      await page.emulateMedia({ reducedMotion: motion });
      const measurements = [];
      for (const width of [320, 390, 768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await page.goto(route);
        await page.evaluate((key) => localStorage.removeItem(key), COOKIE_CONSENT_KEY);
        await page.reload();
        await dialog(page).waitFor();
        await settle(page);
        const geometry = await page.evaluate(() => {
          const header = document.querySelector('header').getBoundingClientRect();
          const banner = document.querySelector('[aria-labelledby="cookie-consent-title"]').getBoundingClientRect();
          return { headerBottom: header.bottom, bannerTop: banner.top, bannerBottom: banner.bottom,
            mainTop: document.querySelector('main').getBoundingClientRect().top,
            overflow: document.documentElement.scrollWidth > innerWidth };
        });
        measurements.push({ width, ...geometry });
        expect(geometry.bannerTop).toBe(geometry.headerBottom);
        expect(geometry.mainTop).toBeGreaterThanOrEqual(geometry.bannerBottom);
        expect(geometry.overflow).toBe(false);
      }
      await attach(testInfo, 'geometry', measurements);
    });
  }
}

for (const route of ['/', '/contact/']) {
  for (const width of [390, 1280]) {
    for (const motion of ['no-preference', 'reduce']) {
      test(`reading anchor ${route} ${width} ${motion}`, async ({ page }, testInfo) => {
        await seedConsent(page);
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ reducedMotion: motion });
        await page.goto(route);
        await page.locator('main p').first().waitFor();
        await page.waitForTimeout(1800);
        await page.evaluate(() => {
          window.scrollTo({ top: 293, behavior: 'instant' });
          window.consentAnchor = document.querySelector('main p');
        });
        await settle(page);
        const read = () => page.evaluate(() => ({ top: window.consentAnchor.getBoundingClientRect().top, y: scrollY }));
        const states = [{ state: 'before', ...await read() }];
        for (const action of ['open', 'options', 'collapse', 'reject', 'open', 'accept']) {
          if (action === 'open') await page.evaluate(() => window.dispatchEvent(new Event('manage-cookies')));
          else if (action === 'options' || action === 'collapse') await dialog(page).getByRole('button', { name: 'Options', exact: true }).click();
          else await dialog(page).getByRole('button', { name: action === 'accept' ? 'Accept' : 'Reject', exact: true }).click();
          await settle(page);
          states.push({ state: action, ...await read() });
        }
        await attach(testInfo, 'anchors', states);
        for (const state of states) expect(Math.abs(state.top - states[0].top), JSON.stringify(states)).toBeLessThanOrEqual(2);
      });
    }
  }
}

for (const route of ['/', '/case-studies/', '/contact/']) {
  for (const viewport of [{ width: 412, height: 823 }, { width: 1350, height: 940 }]) {
    test(`cold CLS ${route} ${viewport.width}`, async ({ browser, browserName }, testInfo) => {
      test.skip(browserName !== 'chromium', 'LayoutShift and CDP throttling are Chromium-only.');
      const measurements = [];
      for (const seeded of [false, true]) {
        for (let run = 0; run < 3; run++) {
          const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
          await context.route('**/*', (route) => {
            const url = new URL(route.request().url());
            return ['127.0.0.1', 'localhost'].includes(url.hostname) ? route.continue() : route.abort();
          });
          await context.addInitScript(({ seeded, key }) => {
            if (seeded) localStorage.setItem(key, JSON.stringify({ necessary: true, analytics: false }));
            window.consentShifts = [];
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) if (!entry.hadRecentInput) window.consentShifts.push({ value: entry.value, time: entry.startTime });
            }).observe({ type: 'layout-shift', buffered: true });
          }, { seeded, key: COOKIE_CONSENT_KEY });
          const page = await context.newPage();
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
          await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750, connectionType: 'cellular4g' });
          await page.goto(`${testInfo.project.use.baseURL || process.env.QA_CONSENT_BASE_URL || 'http://127.0.0.1:4318'}${route}`, { waitUntil: 'load' });
          await page.waitForTimeout(5500);
          // A banner that never mounts would report a perfect score.
          if (seeded) await expect(dialog(page)).toBeHidden();
          else await expect(dialog(page)).toBeVisible();
          await settle(page);
          const shifts = await page.evaluate(() => window.consentShifts);
          const cls = shifts.reduce((sum, entry) => sum + entry.value, 0);
          measurements.push({ seeded, run, cls, shifts });
          await context.close();
        }
      }
      await attach(testInfo, 'cls', measurements);
      expect(measurements).toHaveLength(6);
      for (const row of measurements) expect(row.cls, JSON.stringify(row)).toBeLessThanOrEqual(row.seeded ? 0.01 : 0.1);
    });
  }
}

for (const route of ['/', '/contact/']) {
  for (const width of [390, 1280]) {
    test(`delayed arrival and reading stability ${route} ${width}`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript(() => {
        const readFirstContentFrame = () => {
          const content = document.querySelector('main p');
          if (!content) return requestAnimationFrame(readFirstContentFrame);
          const banner = document.querySelector('[aria-labelledby="cookie-consent-title"]');
          window.firstConsentContentFrame = {
            bannerPresent: !!banner,
            mainTop: document.querySelector('main').getBoundingClientRect().top,
            bannerBottom: banner?.getBoundingClientRect().bottom ?? null,
          };
        };
        requestAnimationFrame(readFirstContentFrame);
      });
      await page.goto(route);
      await page.locator('main p').first().waitFor();
      await page.waitForTimeout(300);
      await page.evaluate(() => { window.scrollTo({ top: 293, behavior: 'instant' }); });
      await settle(page);
      await expect(dialog(page)).toBeHidden();
      const before = await page.locator('main p').first().evaluate((el) => ({ top: el.getBoundingClientRect().top, y: scrollY }));
      await dialog(page).waitFor();
      await page.waitForTimeout(1700);
      const after = await page.locator('main p').first().evaluate((el) => ({ top: el.getBoundingClientRect().top, y: scrollY }));
      const firstFrame = await page.evaluate(() => window.firstConsentContentFrame);
      await attach(testInfo, 'delayed-arrival', { firstFrame, before, after });
      expect(firstFrame.bannerPresent).toBe(false);
      expect(Math.abs(after.top - before.top)).toBeLessThanOrEqual(2);
    });
  }
}

const narrowLocaleCases = [
  {
    route: '/',
    heading: 'We value your privacy',
    buttons: ['Accept', 'Reject', 'Options', 'Close cookie consent banner and reject optional cookies'],
  },
  {
    route: '/de/',
    heading: 'Ihre Privatsphäre ist uns wichtig',
    buttons: ['Akzeptieren', 'Ablehnen', 'Optionen', 'Cookie-Hinweis schließen und optionale Cookies ablehnen'],
  },
];

const rectsOverlap = (a, b) => (
  a.left < b.right
  && a.right > b.left
  && a.top < b.bottom
  && a.bottom > b.top
);

for (const localeCase of narrowLocaleCases) {
  for (const motion of ['no-preference', 'reduce']) {
    test(`narrow consent banner layout ${localeCase.route} ${motion}`, async ({ page }, testInfo) => {
      await clearConsent(page);
      await page.emulateMedia({ reducedMotion: motion });
      await page.setViewportSize({ width: 320, height: 740 });
      await page.goto(localeCase.route);

      const localizedDialog = page.getByRole('dialog', { name: localeCase.heading });
      await localizedDialog.waitFor();
      await waitForConsentBannerEntrance(localizedDialog);
      await settle(page);

      const measurements = [];
      for (const viewport of [{ width: 320, height: 740 }, { width: 390, height: 844 }]) {
        if (viewport.width !== 320) {
          await page.setViewportSize(viewport);
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
          await settle(page);
        }

        const buttonRects = [];
        for (const name of localeCase.buttons) {
          const button = localizedDialog.getByRole('button', { name, exact: true });
          await expect(button).toBeVisible();
          const rect = await button.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height };
          });
          buttonRects.push({ name, ...rect });
        }

        const geometry = await page.evaluate(() => {
          const bannerEl = document.querySelector('[role="dialog"][aria-labelledby="cookie-consent-title"]');
          const headingEl = document.getElementById('cookie-consent-title');
          const bRect = bannerEl.getBoundingClientRect();
          const hRect = headingEl.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(headingEl);
          const textRects = Array.from(range.getClientRects())
            .filter((r) => r.width > 0 && r.height > 0)
            .map((r) => ({ left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }));
          const rangeRect = range.getBoundingClientRect();
          return {
            innerWidth: window.innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            banner: { left: bRect.left, right: bRect.right, top: bRect.top, bottom: bRect.bottom, width: bRect.width, height: bRect.height },
            heading: {
              text: headingEl.textContent,
              left: hRect.left,
              right: hRect.right,
              top: hRect.top,
              bottom: hRect.bottom,
              width: hRect.width,
              height: hRect.height,
              clientWidth: headingEl.clientWidth,
              scrollWidth: headingEl.scrollWidth,
            },
            rangeRect: {
              left: rangeRect.left,
              right: rangeRect.right,
              top: rangeRect.top,
              bottom: rangeRect.bottom,
              width: rangeRect.width,
              height: rangeRect.height,
            },
            textRects,
          };
        });

        const snapshot = { viewport, ...geometry, buttons: buttonRects };
        measurements.push(snapshot);
        const context = JSON.stringify(snapshot);

        expect(geometry.heading.text, context).toBe(localeCase.heading);
        expect(geometry.heading.width, context).toBeGreaterThan(0);
        expect(geometry.textRects.length, context).toBeGreaterThan(0);
        expect(geometry.heading.width, context).toBeGreaterThanOrEqual(geometry.rangeRect.width - 1);
        expect(geometry.heading.scrollWidth, context).toBeLessThanOrEqual(geometry.heading.clientWidth + 1);
        expect(geometry.scrollWidth, context).toBeLessThanOrEqual(geometry.innerWidth);

        for (const textRect of geometry.textRects) {
          expect(textRect.left, context).toBeGreaterThanOrEqual(geometry.heading.left - 1);
          expect(textRect.right, context).toBeLessThanOrEqual(geometry.heading.right + 1);
          for (const btn of buttonRects) {
            expect(rectsOverlap(textRect, btn), `heading text overlaps ${btn.name}: ${context}`).toBe(false);
          }
        }

        for (let i = 0; i < buttonRects.length; i++) {
          const btn = buttonRects[i];
          expect(btn.width, `${btn.name} width: ${context}`).toBeGreaterThanOrEqual(44);
          expect(btn.height, `${btn.name} height: ${context}`).toBeGreaterThanOrEqual(44);
          expect(btn.left, `${btn.name} inside banner left: ${context}`).toBeGreaterThanOrEqual(geometry.banner.left - 1);
          expect(btn.right, `${btn.name} inside banner right: ${context}`).toBeLessThanOrEqual(geometry.banner.right + 1);
          expect(btn.top, `${btn.name} inside banner top: ${context}`).toBeGreaterThanOrEqual(geometry.banner.top - 1);
          expect(btn.bottom, `${btn.name} inside banner bottom: ${context}`).toBeLessThanOrEqual(geometry.banner.bottom + 1);
          expect(btn.left, `${btn.name} inside viewport left: ${context}`).toBeGreaterThanOrEqual(0);
          expect(btn.right, `${btn.name} inside viewport right: ${context}`).toBeLessThanOrEqual(geometry.innerWidth + 0.5);
          for (let j = i + 1; j < buttonRects.length; j++) {
            expect(
              rectsOverlap(btn, buttonRects[j]),
              `${btn.name} overlaps ${buttonRects[j].name}: ${context}`,
            ).toBe(false);
          }
        }

        for (let i = 1; i < buttonRects.length; i++) {
          expect(buttonRects[i].left, `visual left-to-right order: ${context}`).toBeGreaterThan(buttonRects[i - 1].left);
        }
      }

      await attach(testInfo, 'narrow-consent-layout', measurements);
    });
  }
}
