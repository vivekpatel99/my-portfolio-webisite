import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedConsent } from './qa-consent-banner.js';
import { test, expect } from './qa-test.js';
import { routeSeo } from '../../src/lib/seoConfig.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routes = [...Object.keys(routeSeo), '/404.html', '/qa-missing-page/', '/services/qa-missing-service/', '/project/qa-missing-project/'];

function assertThemeTags(tags, context) {
  expect(tags, context).toEqual(['#0C0D0D']);
}

async function themeTagsInHtml(page, html) {
  return page.evaluate(rawHtml => [...new DOMParser().parseFromString(rawHtml, 'text/html')
    .querySelectorAll('meta[name="theme-color"]')].map(meta => meta.content), html);
}

test.beforeEach(async ({ page }, testInfo) => {
  expect(await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches))
    .toBe(testInfo.project.use.contextOptions.reducedMotion === 'reduce');
  await seedConsent(page);
});

test('every public and missing route declares the dark scheme in rendered and served HTML', async ({ page }) => {
  for (const route of routes) {
    const response = await page.goto(route);
    await expect(page.locator('#site-footer'), route).toBeVisible();
    await expect(page.locator('html'), route).toHaveCSS('color-scheme', 'dark');
    const servedTags = await themeTagsInHtml(page, await response.text());
    const renderedTags = await page.locator('meta[name="theme-color"]').evaluateAll(tags => tags.map(tag => tag.content));
    assertThemeTags(servedTags, `${route} served HTML`);
    assertThemeTags(renderedTags, `${route} rendered HTML`);
  }
});

test('built root, static routes, and 404 retain exactly one theme tag', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium-1440-no-preference', 'Static files are shared by all browser projects');
  const files = ['index.html', '404.html', ...Object.keys(routeSeo).filter(route => route !== '/').map(route => `${route.slice(1)}/index.html`)];
  for (const file of files) {
    const html = fs.readFileSync(path.join(repoRoot, 'dist', file), 'utf8');
    assertThemeTags(await themeTagsInHtml(page, html), `dist/${file}`);
  }
});

async function verifyContactControls({ page, browserName }, testInfo, { delayedTransition = false } = {}) {
  const mutationRequests = [];
  await page.addInitScript(() => {
    window.__qaNativeSubmitCount = 0;
    document.addEventListener('submit', () => { window.__qaNativeSubmitCount += 1; }, true);
  });
  page.on('request', request => {
    if (request.method() === 'POST' && /\/api\/mutation/.test(request.url())) mutationRequests.push(request.url());
  });
  await page.goto('/contact/');
  const budget = page.getByLabel('Budget Range');
  const description = page.getByLabel('Project Description *');
  await expect(budget).toBeVisible();
  await expect(description).toBeVisible();
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('[data-page-entrance]')].every((el) => {
    const style = getComputedStyle(el);
    const matrix = style.transform === 'none' ? null : new DOMMatrixReadOnly(style.transform);
    return Number(style.opacity) === 1 && (!matrix || Math.abs(matrix.m42) < 0.1);
  }))).toBe(true);
  if (delayedTransition) {
    await page.addStyleTag({ content: '.contact-detection-frame { transition-delay: 400ms; }' });
  }
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(0, 0);
  let initialControls = null;

  async function verifyState(state, { focusId = null, budgetValue = '' } = {}) {
    const reducedMotion = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
    expect(reducedMotion).toBe(testInfo.project.use.contextOptions.reducedMotion === 'reduce');
    let controls;
    await expect(async () => {
      controls = await page.locator('#budget, #description').evaluateAll(elements => elements.map(element => {
        const style = getComputedStyle(element);
        const frame = element.closest('.contact-detection-frame');
        const frameStyle = getComputedStyle(frame);
        const rect = element.getBoundingClientRect();
        return {
          id: element.id,
          rect: { x: rect.x, width: rect.width, height: rect.height },
          value: element.value,
          focused: element === document.activeElement,
          color: style.color,
          background: style.backgroundColor,
          border: style.border,
          font: style.font,
          resize: style.resize,
          colorScheme: style.colorScheme,
          frameFilled: frame.getAttribute('data-filled'),
          frameBackground: frameStyle.backgroundColor,
          frameImage: frameStyle.backgroundImage,
          cornerColor: frameStyle.getPropertyValue('--corner-color').trim(),
          transitionDuration: frameStyle.transitionDuration,
        };
      }));
      expect(controls).toHaveLength(2);
      for (const control of controls) {
        const focused = control.id === focusId;
        expect(control.focused, `${state} ${control.id} focus`).toBe(focused);
        const frameBackground = control.frameBackground.match(/^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/);
        expect(frameBackground, `${state} ${control.id} frame background`).not.toBeNull();
        expect(frameBackground.slice(1, 4).map(Number), `${state} ${control.id} frame RGB`).toEqual(focused ? [167, 139, 250] : [255, 255, 255]);
        // Native CSS serialization can quantize the authored alpha to 8 bits.
        expect(Math.abs(Number(frameBackground[4] ?? 1) - (focused ? 0.07 : 0.025))).toBeLessThanOrEqual(1 / 255);
      }
    }).toPass({ timeout: 10_000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    for (const control of controls) {
      expect(control.rect.x).toBeGreaterThanOrEqual(0);
      expect(control.rect.x + control.rect.width).toBeLessThanOrEqual(page.viewportSize().width);
      expect(control.background).toBe('rgba(0, 0, 0, 0)');
      expect(control.focused).toBe(control.id === focusId);
      const cornerRgb = control.focused ? 'rgb(167, 139, 250)' : 'rgb(107, 114, 128)';
      expect(control.cornerColor).toBe(control.focused ? '#a78bfa' : '#6b7280');
      const cornerGradients = control.frameImage.match(/linear-gradient\((?:[^()]|\([^()]*\))*\)/g);
      expect(cornerGradients).toHaveLength(8);
      for (const gradient of cornerGradients) {
        expect(gradient, `${state} ${control.id} corner gradient`).toBe(`linear-gradient(${cornerRgb}, ${cornerRgb})`);
      }
      expect(control.transitionDuration).toBe(reducedMotion ? '0s' : '0.15s');
      if (control.id === 'budget') {
        expect(control.value).toBe(budgetValue);
        expect(control.frameFilled).toBe(budgetValue ? 'true' : 'false');
        expect(control.colorScheme).toBe('dark');
        expect(control.color).toBe(budgetValue ? 'rgb(255, 255, 255)' : 'rgb(156, 163, 175)');
      } else {
        expect(control.color).toBe('rgb(255, 255, 255)');
      }
      if (initialControls) {
        const initialRect = initialControls.find(initial => initial.id === control.id).rect;
        for (const dimension of ['x', 'width', 'height']) {
          expect(Math.abs(control.rect[dimension] - initialRect[dimension]), `${state} ${control.id} ${dimension}`).toBeLessThanOrEqual(0.5);
        }
      }
    }
    initialControls ??= controls;
  }

  await verifyState('default');
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await page.getByLabel('Email Address *').focus();
  await page.keyboard.press(tab);
  await expect(budget).toBeFocused();
  await verifyState('select-focused', { focusId: 'budget' });
  await budget.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await expect(budget).toBeFocused();
  await budget.press('Space');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(budget).toContainText('< €5,000');
  await expect(budget).toBeFocused();
  await expect(budget.locator('..')).toHaveAttribute('data-filled', 'true');
  await page.keyboard.press(tab);
  await expect(description).toBeFocused();
  await expect(budget).toContainText('< €5,000');
  await verifyState('textarea-focused', { focusId: 'description', budgetValue: '< €5k' });
  await page.keyboard.type('Synthetic QA project description.');
  await expect(description).toHaveValue('Synthetic QA project description.');
  await page.keyboard.press(tab);
  await expect(page.getByRole('button', { name: /Send project request/i })).toBeFocused();
  await expect(budget).toContainText('< €5,000');
  await verifyState('populated', { budgetValue: '< €5k' });
  expect(await page.evaluate(() => window.__qaNativeSubmitCount)).toBe(0);
  expect(mutationRequests).toEqual([]);
}

test('contact controls preserve layout, visual states, and keyboard access', async ({ page, browserName }, testInfo) => {
  await verifyContactControls({ page, browserName }, testInfo);
});

test('contact controls wait for delayed focus transitions before capturing visual states', async ({ page, browserName }, testInfo) => {
  await verifyContactControls({ page, browserName }, testInfo, { delayedTransition: true });
});
