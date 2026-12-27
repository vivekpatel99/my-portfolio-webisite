import { defineConfig, devices } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLoopbackPreviewUrl } from './qa-local-only.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
process.env.QA_AXE_PATH ||= path.join(repoRoot, 'node_modules/axe-core/axe.min.js');

const baseURL = process.env.QA_SEMANTICS_BASE_URL || 'http://127.0.0.1:3259';
assertLoopbackPreviewUrl(baseURL);
process.env.QA_LOCAL_ONLY = '1';
const outputDir = process.env.QA_SEMANTICS_OUTPUT_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'horizons-semantics-'));
process.env.QA_SEMANTICS_OUTPUT_DIR = outputDir;

export default defineConfig({
  testDir: '.',
  testMatch: 'qa-semantics.spec.js',
  timeout: 60_000,
  fullyParallel: Boolean(process.env.CI),
  workers: process.env.CI ? 4 : 1,
  use: { baseURL, serviceWorkers: 'block', screenshot: 'off', trace: 'off', video: 'off' },
  outputDir: path.join(outputDir, 'test-results'),
  reporter: [['list'], ['json', { outputFile: path.join(outputDir, 'results.json') }]],
  projects: ['chromium', 'webkit'].flatMap((browserName) => [390, 1440].flatMap((width) =>
    ['no-preference', 'reduce'].map((reducedMotion) => ({
      name: `${browserName}-${width}-${reducedMotion}`,
      use: {
        ...devices[browserName === 'webkit' ? 'Desktop Safari' : 'Desktop Chrome'],
        viewport: { width, height: width === 390 ? 844 : 900 },
        reducedMotion,
      },
    })))),
});
