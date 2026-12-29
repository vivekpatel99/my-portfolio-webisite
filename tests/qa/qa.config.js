import { defineConfig, devices } from '@playwright/test';
import path from 'path';
import { fileURLToPath } from 'url';
import { SITE_URL } from '../../src/lib/siteOrigin.js';
import { resolveQaTargets } from './qa-local-only.js';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(testDir, '../..');

export function resolveQaArtifactDir({
  repoRoot: root,
  fakeSentry = process.env.QA_FAKE_SENTRY === '1',
}) {
  const defaultDir = fakeSentry
    ? path.join('playwright-output', 'telemetry-boundary')
    : 'playwright-output';
  return path.resolve(root, defaultDir);
}

const artifactDir = resolveQaArtifactDir({ repoRoot });

const previewURL = process.env.QA_PREVIEW_URL ?? 'http://127.0.0.1:3000';
const prodURL = process.env.QA_PROD_URL ?? SITE_URL;
const liveContactURL = process.env.QA_LIVE_CONTACT_BASE_URL ?? prodURL;
const includeLiveContactSubmit = process.env.QA_LIVE_CONTACT_SUBMIT === '1';
const localOnly = process.env.QA_LOCAL_ONLY === '1';
const safeArtifactMode = process.env.QA_ARTIFACT_SAFE_MODE === '1';

export function assertSafeArtifactConfiguration({ safeArtifacts, localOnly, includeLiveContactSubmit }) {
  if (safeArtifacts && (!localOnly || includeLiveContactSubmit)) {
    throw new Error('QA_ARTIFACT_SAFE_MODE requires QA_LOCAL_ONLY=1 with live contact submission disabled');
  }
}

export function qaNetworkOptions({ localOnly }) {
  // Request routes do not see service-worker-handled traffic, so local-only QA blocks registration.
  return { serviceWorkers: localOnly ? 'block' : 'allow' };
}

assertSafeArtifactConfiguration({ safeArtifacts: safeArtifactMode, localOnly, includeLiveContactSubmit });

export function qaPassiveSpecs({ environment, localOnly }) {
  return [
    'qa-a11y.spec.js',
    'qa-local-navigation.spec.js',
    'qa-contact.spec.js',
    'qa-consent.spec.js',
    'qa-cursor.spec.js',
    'qa-edge.spec.js',
    ...(localOnly ? ['qa-budget.spec.js', 'qa-focus.spec.js', 'qa-fragments.spec.js', 'qa-hero-motion.spec.js', 'qa-route-recovery.spec.js', 'qa-service-loading.spec.js', 'qa-language.spec.js', 'qa-static-home.spec.js', 'qa-static-contact.spec.js', 'qa-static-policies.spec.js'] : []),
    'qa-responsive.spec.js',
    'qa-routes.spec.js',
    ...(environment === 'preview' ? ['qa-testimonials.spec.js', 'qa-hero-ocr-labels.spec.js', 'qa-evidence-labels.spec.js', 'qa-card-diagrams.spec.js'] : []),
    'qa-upgrade-interactions.spec.js',
    'qa-visual.spec.js',
  ];
}

export function qaPassiveProjects({ localOnly, previewURL, prodURL }) {
  return resolveQaTargets({ localOnly, previewURL, prodURL }).flatMap(([environment, baseURL]) => {
    const testMatch = qaPassiveSpecs({ environment, localOnly });
    return [
      {
        name: `${environment}-desktop`,
        testMatch,
        use: { ...devices['Desktop Chrome'], baseURL, ...qaNetworkOptions({ localOnly }) },
      },
      {
        name: `${environment}-mobile`,
        testMatch,
        use: {
          ...devices['iPhone 14'], browserName: 'chromium', baseURL, ...qaNetworkOptions({ localOnly }),
        },
      },
    ];
  });
}

const passiveProjects = qaPassiveProjects({ localOnly, previewURL, prodURL });

const liveProjects = includeLiveContactSubmit && !localOnly
  ? [
      {
        name: 'prod-live-contact-submit',
        testMatch: 'qa-contact-live.spec.js',
        use: { ...devices['Desktop Chrome'], baseURL: liveContactURL },
      },
    ]
  : [];

// Keep the additional browser family bounded to the interactions that regressed.
// These projects are never pointed at the public deployment.
const webkitRegressionProjects = localOnly ? [
  {
    name: 'preview-webkit-desktop',
    testMatch: ['qa-budget.spec.js', 'qa-focus.spec.js', 'qa-fragments.spec.js', 'qa-cursor.spec.js', 'qa-route-recovery.spec.js', 'qa-service-loading.spec.js', 'qa-evidence-labels.spec.js', 'qa-testimonials.spec.js', 'qa-card-diagrams.spec.js', 'qa-language.spec.js', 'qa-static-home.spec.js', 'qa-static-contact.spec.js', 'qa-static-policies.spec.js'],
    use: { ...devices['Desktop Safari'], baseURL: previewURL, ...qaNetworkOptions({ localOnly }) },
  },
  {
    name: 'preview-webkit-mobile',
    testMatch: ['qa-budget.spec.js', 'qa-focus.spec.js', 'qa-fragments.spec.js', 'qa-cursor.spec.js', 'qa-route-recovery.spec.js', 'qa-service-loading.spec.js', 'qa-evidence-labels.spec.js', 'qa-testimonials.spec.js', 'qa-card-diagrams.spec.js', 'qa-language.spec.js', 'qa-static-home.spec.js', 'qa-static-contact.spec.js', 'qa-static-policies.spec.js'],
    use: { ...devices['iPhone 14'], baseURL: previewURL, ...qaNetworkOptions({ localOnly }) },
  },
] : [];

export function qaCaptureOptions({ safeArtifacts = safeArtifactMode } = {}) {
  if (safeArtifacts) {
    return {
      // Raw Playwright captures can contain form input, DOM, network, and storage data.
      // CI publishes reconstructed JSON only; it must not create those capture classes.
      screenshot: 'off',
      trace: 'off',
      video: 'off',
      storageState: undefined,
    };
  }

  return {
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  };
}

export default defineConfig({
  testDir,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // Split CI shards by individual test while matching 4-vCPU ubuntu-latest runners.
  fullyParallel: Boolean(process.env.CI),
  workers: process.env.CI ? 4 : undefined,
  use: qaCaptureOptions(),
  outputDir: path.join(artifactDir, 'test-results'),
  reporter: [['list'], ['json', { outputFile: path.join(artifactDir, 'qa-results.json') }]],
  projects: [...passiveProjects, ...webkitRegressionProjects, ...liveProjects],
});
