import { seedConsent } from './qa-consent-banner.js';
import { expect, test } from './qa-test.js';
import { translatedRoutePairs } from '../../src/lib/localizedRoutes.js';
import { absoluteUrl } from '../../src/lib/seoConfig.js';
import { caseStudySlugs, collectionCaseStudies } from '../../src/data/caseStudies.js';

test.skip(process.env.QA_LOCAL_ONLY !== '1', 'Language acceptance requires a loopback build preview.');

const withSlash = (route) => route === '/' ? route : `${route}/`;

test('all translated pairs have reciprocal static metadata, headings, and switch links', async ({ request }) => {
  const sitemap = await (await request.get('/sitemap.xml')).text();
  for (const pair of translatedRoutePairs) {
    for (const locale of ['en', 'de']) {
      const path = pair[locale];
      const counterpart = locale === 'en' ? 'de' : 'en';
      const response = await request.get(withSlash(path));
      expect(response.status(), path).toBe(200);
      const html = await response.text();
      expect(html).toContain(`<html lang="${locale}">`);
      expect(html).toContain(`rel="canonical" href="${absoluteUrl(path)}"`);
      const head = html.split('</head>')[0];
      for (const language of ['en', 'de', 'x-default']) {
        const url = absoluteUrl(pair[language === 'x-default' ? 'en' : language]);
        expect(head).toContain(`rel="alternate" hreflang="${language}" href="${url}"`);
        expect(head.match(new RegExp(`hreflang="${language}"`, 'g'))).toHaveLength(1);
      }
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      const target = withSlash(pair[counterpart]);
      expect(html).toMatch(new RegExp(`<a\\b(?=[^>]*href="${target}")(?=[^>]*lang="${counterpart}")[^>]*>`));
      expect(sitemap).toContain(`<loc>${absoluteUrl(path)}</loc>`);
    }
  }
  for (const slug of caseStudySlugs) expect(sitemap).not.toContain(`/de/project/${slug}/`);
});

test('mobile keyboard switching preserves a query and section anchor through Back', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedConsent(page);
  await page.goto('/?utm_source=qa#services');
  // Wait for the initial hash navigation to finish before moving keyboard focus.
  await expect(page.locator('#services')).toBeFocused();
  const toggle = page.locator('header button[aria-controls="mobile-menu"]');
  await toggle.focus();
  await expect(toggle).toBeFocused();
  await page.keyboard.press('Enter');
  const menu = page.getByRole('dialog', { name: 'Navigation menu' });
  await expect(menu.getByRole('button', { name: 'Close navigation menu' })).toBeFocused();
  const germanLink = menu.getByRole('link', { name: 'Deutsch' });
  for (let step = 0; step < 5; step += 1) await page.keyboard.press('Tab');
  await expect(germanLink).toBeFocused();
  await expect(germanLink).toHaveAttribute('href', '/de/?utm_source=qa#services');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/de\/\?utm_source=qa#services$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', absoluteUrl('/de'));
  await expect(page.locator('link[rel="alternate"][hreflang="x-default"]')).toHaveAttribute('href', absoluteUrl('/'));
  await expect(page.locator('#services')).toBeFocused();
  await expect(menu).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.goBack();
  await expect(page).toHaveURL(/\/\?utm_source=qa#services$/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('#services')).toBeFocused();
});

test('a German case card opens the English article and can return to its German collection', async ({ page }) => {
  await seedConsent(page);
  await page.goto('/de/case-studies/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('FALLSTUDIEN');
  await page.getByRole('button', { name: 'Mehr laden' }).click();
  const article = page.getByRole('link', { name: /Fallstudie auf Englisch/ }).nth(6);
  await expect(article).toHaveAccessibleName(`${collectionCaseStudies[6].germanCard.title} (Fallstudie auf Englisch)`);
  await expect(article).toHaveAttribute('hreflang', 'en');
  await article.evaluate((element) => element.scrollIntoView({ block: 'center', behavior: 'instant' }));
  const departureY = await page.evaluate(() => window.scrollY);
  await article.click();
  await expect(page).toHaveURL(/\/project\/[^/]+\//);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  const returnLink = page.getByRole('link', { name: 'Fallstudien auf Deutsch' });
  await expect(returnLink).toHaveAttribute('href', '/de/case-studies/?resume=1');
  await returnLink.click();
  await expect(page).toHaveURL(/\/de\/case-studies\/$/);
  await expect(page.getByRole('button', { name: 'Alle Fallstudien angezeigt' })).toHaveAttribute('aria-disabled', 'true');
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  await expect(page.getByRole('link', { name: /Fallstudie auf Englisch/ })).toHaveCount(collectionCaseStudies.length);
  const returned = page.locator(`#main-content a[data-case-study-slug="${collectionCaseStudies[6].slug}"]`);
  await expect(returned).toBeInViewport();
  await expect(returned).toBeFocused();
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - departureY)).toBeLessThanOrEqual(100);
  await page.keyboard.press('Tab');
  const nextCard = page.locator(`#main-content a[data-case-study-slug="${collectionCaseStudies[7].slug}"]`);
  await expect(nextCard).toBeFocused();
  await expect(page.getByRole('link', { name: /Fallstudie auf Englisch/ })).toHaveCount(collectionCaseStudies.length);
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(departureY - 100);
});

test('German collection labels and long service terms fit at 320px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/de/case-studies/');
  const more = page.getByRole('button', { name: 'Mehr laden' });
  await expect(more).toBeEnabled();
  const label = more.locator('.detection-label');
  expect(await label.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

  await page.goto('/de/services/data-extraction-automation-sprint/');
  const item = page.getByRole('listitem').filter({ hasText: 'Dokumentenmanagementsystem' });
  await expect(item).toBeVisible();
  expect(await item.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test.describe('German direct visits without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('the native mobile menu switches to the counterpart and German contact has an email fallback', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/de/contact/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/KOSTEN FÜR IHR PROJEKT/);
    await expect(page.getByRole('heading', { name: 'Projektdetails per E-Mail senden' })).toBeVisible();
    await expect(page.locator('#main-content a[href^="mailto:"]').first()).toBeVisible();
    await expect(page.locator('form')).toHaveCount(0);
    await page.locator('header summary').click();
    await page.getByRole('navigation', { name: 'Navigationsmenü' }).getByRole('link', { name: 'English' }).click();
    await expect(page).toHaveURL(/\/contact\/$/);
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});
