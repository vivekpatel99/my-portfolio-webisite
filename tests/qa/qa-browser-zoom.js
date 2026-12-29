import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from './qa-test.js';
import { guardLocalNavigation, guardLocalWebSocket } from './qa-navigation-guard.js';

const extensionPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fixtures/browser-zoom-extension');

const readViewport = (page) => page.evaluate(() => ({
  innerWidth: window.innerWidth,
  innerHeight: window.innerHeight,
  scale: window.visualViewport?.scale ?? 1,
}));

/**
 * Open baseURL in Chromium at real 200% browser zoom (chrome.tabs.setZoom), not CDP page scale.
 * Browser zoom changes the layout viewport (innerWidth halves); pinch/visual zoom does not.
 * `prepare` runs before the first navigation; `run` gets the zoomed page and both viewports.
 */
export async function withBrowserZoomContext({ baseURL, prepare }, run) {
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'qa-browser-zoom-'));
  let context;
  try {
    // Claim project-merged keys so runBeforeCreateBrowserContext cannot inject
    // iPhone isMobile/hasTouch or Desktop/iPhone deviceScaleFactor (incompatible with
    // viewport:null). Always allow service workers so the zoom extension SW can load
    // even under QA_LOCAL_ONLY (project would otherwise set serviceWorkers:block).
    context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      viewport: null,
      isMobile: false,
      hasTouch: false,
      // undefined claims the key so runBeforeCreateBrowserContext will not merge
      // project deviceScaleFactor (Desktop Chrome=1 / iPhone=3); omit would still merge.
      deviceScaleFactor: undefined,
      serviceWorkers: 'allow',
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        '--window-size=1440,900',
      ],
    });

    // Persistent context bypasses qa-test.js auto fixtures, so install guards explicitly.
    // qa-regression.config.js always sets QA_LOCAL_ONLY, so its suites are always guarded.
    if (process.env.QA_LOCAL_ONLY === '1') {
      await context.routeWebSocket('**/*', guardLocalWebSocket);
      await context.route('**/*', guardLocalNavigation);
    }

    const serviceWorker = context.serviceWorkers()[0]
      || await context.waitForEvent('serviceworker', { timeout: 15_000 });
    const page = context.pages()[0] || await context.newPage();
    await prepare(page);
    await page.goto(baseURL);
    const before = await readViewport(page);

    await serviceWorker.evaluate(async (targetOrigin) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url?.startsWith(targetOrigin))
        || tabs.find((candidate) => candidate.active);
      if (!tab?.id) throw new Error(`No tab found for ${targetOrigin}`);
      await chrome.tabs.setZoom(tab.id, 2);
    }, new URL(baseURL).origin);

    await expect.poll(async () => {
      const { innerWidth, scale } = await readViewport(page);
      return innerWidth <= before.innerWidth * 0.55 && Math.abs(scale - 1) < 0.05;
    }, { timeout: 15_000 }).toBe(true);

    const after = await readViewport(page);
    // Prove browser zoom (layout viewport shrinks), not pinch/visual zoom.
    expect(after.scale).toBeCloseTo(1, 1);
    expect(after.innerWidth).toBeGreaterThanOrEqual(Math.floor(before.innerWidth / 2) - 2);
    expect(after.innerWidth).toBeLessThanOrEqual(Math.ceil(before.innerWidth / 2) + 2);

    await run({ page, before, after });
  } finally {
    await context?.close();
    await fs.rm(userDataDir, { recursive: true, force: true });
  }
}
