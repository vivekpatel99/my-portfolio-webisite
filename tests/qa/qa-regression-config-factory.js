import { devices } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONVEX_MOCK_HOSTS } from './qa-convex-transport-mock.js';
import { assertLoopbackPreviewUrl } from './qa-local-only.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const desktopDevice = (browserName) => devices[browserName === 'webkit' ? 'Desktop Safari' : 'Desktop Chrome'];

// One project per browser, viewport and motion preference. Playwright ignores a
// top-level use.reducedMotion, so the preference must go through contextOptions.
function matrix(viewports, useFor = ({ browserName }) => ({ browserName })) {
  return ['chromium', 'webkit'].flatMap((browserName) =>
    viewports.flatMap(([width, height]) =>
      ['no-preference', 'reduce'].map((reducedMotion) => ({
        name: `${browserName}-${width}-${reducedMotion}`,
        use: {
          ...useFor({ browserName, width }),
          viewport: { width, height },
          contextOptions: { reducedMotion },
        },
      })),
    ),
  );
}

/** Regression suites by QA_REGRESSION_SUITE name. `webServerEnv` marks suites that can build and serve themselves. */
export const regressionSuites = {
  'action-family': {
    urlEnv: 'QA_ACTION_BASE_URL',
    outputDirEnv: 'QA_ACTION_OUTPUT_DIR',
    port: 3000,
    timeout: 60_000,
    expectTimeout: 10_000,
    localWorkers: 2,
    jsonReport: 'results.json',
    projects: matrix([[1440, 900], [980, 1324], [390, 844], [320, 740]],
      ({ browserName, width }) => ({ browserName, hasTouch: width < 768 })),
  },
  budget: {
    urlEnv: 'QA_BUDGET_BASE_URL',
    outputDirEnv: 'QA_BUDGET_OUTPUT_DIR',
    port: 4278,
    timeout: 40_000,
    jsonReport: 'qa-results.json',
    projects: matrix([[320, 844], [390, 844], [1440, 900]], ({ browserName, width }) => ({
      ...(browserName === 'webkit' && width < 1440 ? devices['iPhone 13'] : desktopDevice(browserName)),
      browserName,
      hasTouch: width < 1440,
    })),
  },
  'color-scheme': {
    urlEnv: 'QA_COLOR_SCHEME_BASE_URL',
    outputDirEnv: 'QA_COLOR_SCHEME_OUTPUT_DIR',
    port: 4261,
    timeout: 120_000,
    expectTimeout: 10_000,
    projects: matrix([[390, 844], [1440, 900]]),
  },
  'consent-layout': {
    urlEnv: 'QA_CONSENT_BASE_URL',
    outputDirEnv: 'QA_CONSENT_OUTPUT_DIR',
    port: 4318,
    timeout: 90_000,
    resultsDir: 'results',
    jsonReport: 'report.json',
    // Both consent specs set their own viewport and motion preference per test.
    projects: ['chromium', 'webkit'].map((browserName) => ({ name: `consent-${browserName}`, use: { browserName } })),
  },
  'contact-social-targets': {
    urlEnv: 'QA_CONTACT_SOCIAL_BASE_URL',
    outputDirEnv: 'QA_CONTACT_SOCIAL_OUTPUT_DIR',
    port: 4407,
    timeout: 60_000,
    projects: matrix([[320, 740], [390, 844], [1440, 900]],
      ({ browserName, width }) => ({ browserName, hasTouch: width < 1440 })),
  },
  'entry-bundle': {
    urlEnv: 'QA_ENTRY_BASE_URL',
    outputDirEnv: 'QA_ENTRY_OUTPUT_DIR',
    port: 4264,
    timeout: 240_000,
    expectTimeout: 10_000,
    resultsDir: 'results',
    jsonReport: 'results.json',
    // The spec covers both motion preferences inside each project.
    projects: [
      { name: 'entry-chromium-desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
      { name: 'entry-chromium-mobile', use: { ...devices['iPhone 14'], browserName: 'chromium', viewport: { width: 390, height: 900 } } },
      { name: 'entry-webkit-desktop', use: { ...devices['Desktop Safari'], viewport: { width: 1440, height: 900 } } },
      { name: 'entry-webkit-mobile', use: { ...devices['iPhone 14'], viewport: { width: 390, height: 900 } } },
    ],
  },
  'footer-targets': {
    urlEnv: 'QA_FOOTER_BASE_URL',
    outputDirEnv: 'QA_FOOTER_OUTPUT_DIR',
    port: 4276,
    timeout: 180_000,
    webServerEnv: '',
    projects: matrix([[320, 844], [390, 844], [1440, 900]]),
  },
  'navigation-ctas': {
    urlEnv: 'QA_NAVIGATION_CTA_BASE_URL',
    outputDirEnv: 'QA_NAVIGATION_CTA_OUTPUT_DIR',
    port: 4277,
    timeout: 60_000,
    expectTimeout: 10_000,
    jsonReport: 'results.json',
    webServerEnv: `VITE_CONVEX_URL=https://${CONVEX_MOCK_HOSTS.navigation} VITE_SENTRY_DSN= VITE_GA_TRACKING_ID= `,
    // Mobile-width desktop browsers retain real mouse modifier/middle-click input.
    projects: matrix([[1440, 900], [390, 844]], ({ browserName }) => desktopDevice(browserName)),
  },
  'route-metadata': {
    urlEnv: 'QA_PREVIEW_URL',
    outputDirEnv: 'QA_METADATA_OUTPUT_DIR',
    port: 3000,
    timeout: 30_000,
    expectTimeout: 10_000,
    resultsDir: 'results',
    jsonReport: 'results.json',
    projects: matrix([[390, 844], [1280, 800]]),
  },
  semantics: {
    urlEnv: 'QA_SEMANTICS_BASE_URL',
    outputDirEnv: 'QA_SEMANTICS_OUTPUT_DIR',
    port: 3259,
    timeout: 60_000,
    jsonReport: 'results.json',
    projects: matrix([[390, 844], [1440, 900]], ({ browserName }) => desktopDevice(browserName)),
  },
  typography: {
    urlEnv: 'QA_TYPOGRAPHY_BASE_URL',
    outputDirEnv: 'QA_TYPOGRAPHY_OUTPUT_DIR',
    port: 4260,
    timeout: 60_000,
    localWorkers: 2,
    jsonReport: 'results.json',
    projects: matrix([[320, 844], [360, 844], [390, 844], [430, 844], [1024, 900], [1440, 900]]),
  },
};

/**
 * Build one suite's Playwright config without touching the filesystem.
 * The output directory is pinned in `env` because workers reload the config
 * and must resolve the same path as the runner.
 */
export function createRegressionConfig(suiteName, env = process.env, argv = process.argv) {
  if (!Object.hasOwn(regressionSuites, suiteName ?? '')) {
    throw new Error(`QA_REGRESSION_SUITE must be one of: ${Object.keys(regressionSuites).join(', ')} (received ${JSON.stringify(suiteName)})`);
  }
  const suite = regressionSuites[suiteName];

  const suppliedURL = env[suite.urlEnv] || env.QA_PREVIEW_URL;
  const baseURL = suppliedURL || `http://127.0.0.1:${suite.port}`;
  assertLoopbackPreviewUrl(baseURL);

  const outputDir = path.resolve(env[suite.outputDirEnv]
    || path.join(os.tmpdir(), `portfolio-${suiteName}-${process.pid}-${randomUUID()}`));
  if (outputDir === repoRoot || outputDir.startsWith(`${repoRoot}${path.sep}`)) {
    throw new Error(`${suite.outputDirEnv} must be outside the repository`);
  }
  env[suite.outputDirEnv] = outputDir;
  const distDir = path.join(outputDir, 'dist');

  const reporter = [['list']];
  // The JSON reporter writes its file even when Playwright only lists tests.
  if (suite.jsonReport && !argv.includes('--list')) {
    reporter.push(['json', { outputFile: path.join(outputDir, suite.jsonReport) }]);
  }

  return {
    testDir: '.',
    testMatch: suiteName === 'consent-layout' && env.QA_CONSENT_EXISTING === '1'
      ? 'qa-consent.spec.js'
      : `qa-${suiteName}.spec.js`,
    timeout: suite.timeout,
    expect: suite.expectTimeout ? { timeout: suite.expectTimeout } : undefined,
    fullyParallel: Boolean(env.CI),
    workers: env.CI ? 4 : (suite.localWorkers ?? 1),
    outputDir: path.join(outputDir, suite.resultsDir ?? 'test-results'),
    reporter,
    use: { baseURL, serviceWorkers: 'block', screenshot: 'off', trace: 'off', video: 'off' },
    webServer: suite.webServerEnv === undefined || suppliedURL ? undefined : {
      command: `${suite.webServerEnv}vite build --outDir "${distDir}" --emptyOutDir && vite preview --outDir "${distDir}" --host 127.0.0.1 --port ${suite.port} --strictPort`,
      cwd: repoRoot,
      url: baseURL,
      timeout: 180_000,
      reuseExistingServer: false,
    },
    projects: suite.projects,
  };
}
