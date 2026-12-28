// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createRegressionConfig, regressionSuites } from '../tests/qa/qa-regression-config-factory.js';
import { suites as runnerSuites } from './run-regression-qa.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { scripts } = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const RUN = ['node', 'playwright', 'test'];

const expected = {
  'action-family': { projects: 16, timeout: 60_000, expectTimeout: 10_000, workers: 2, report: 'results.json', results: 'test-results', viewports: ['1440x900', '980x1324', '390x844', '320x740'] },
  budget: { projects: 12, timeout: 40_000, workers: 1, report: 'qa-results.json', results: 'test-results', viewports: ['320x844', '390x844', '1440x900'] },
  'color-scheme': { projects: 8, timeout: 120_000, expectTimeout: 10_000, workers: 1, results: 'test-results', viewports: ['390x844', '1440x900'] },
  'consent-layout': { projects: 2, timeout: 90_000, workers: 1, report: 'report.json', results: 'results' },
  'contact-social-targets': { projects: 12, timeout: 60_000, workers: 1, results: 'test-results', viewports: ['320x740', '390x844', '1440x900'] },
  'entry-bundle': { projects: 4, timeout: 240_000, expectTimeout: 10_000, workers: 1, report: 'results.json', results: 'results' },
  'footer-targets': { projects: 12, timeout: 180_000, workers: 1, results: 'test-results', viewports: ['320x844', '390x844', '1440x900'] },
  'navigation-ctas': { projects: 8, timeout: 60_000, expectTimeout: 10_000, workers: 1, report: 'results.json', results: 'test-results', viewports: ['1440x900', '390x844'] },
  'route-metadata': { projects: 8, timeout: 30_000, expectTimeout: 10_000, workers: 1, report: 'results.json', results: 'results', viewports: ['390x844', '1280x800'] },
  semantics: { projects: 8, timeout: 60_000, workers: 1, report: 'results.json', results: 'test-results', viewports: ['390x844', '1440x900'] },
  typography: { projects: 24, timeout: 60_000, workers: 2, report: 'results.json', results: 'test-results', viewports: ['320x844', '360x844', '390x844', '430x844', '1024x900', '1440x900'] },
};
const names = Object.keys(expected);

describe('regression suite registry', () => {
  it('matches the regression runner and its npm scripts', () => {
    expect(Object.keys(regressionSuites)).toEqual(names);
    expect(runnerSuites.map(({ name, urlEnv }) => [name, urlEnv]))
      .toEqual(Object.entries(regressionSuites).map(([name, { urlEnv }]) => [name, urlEnv]));
    for (const { name, script } of runnerSuites) {
      expect(scripts[script]).toBe(`QA_REGRESSION_SUITE=${name} playwright test -c tests/qa/qa-regression.config.js`);
    }
  });

  it('keeps all 114 projects', () => {
    expect(names.reduce((total, name) => total + createRegressionConfig(name, {}, RUN).projects.length, 0)).toBe(114);
  });

  it.each(names)('preserves the %s settings', (name) => {
    const want = expected[name];
    const env = { [regressionSuites[name].outputDirEnv]: '/tmp/qa-regression-explicit' };
    const config = createRegressionConfig(name, env, RUN);
    expect(config).toMatchObject({
      testMatch: `qa-${name}.spec.js`,
      timeout: want.timeout,
      workers: want.workers,
      fullyParallel: false,
      outputDir: `/tmp/qa-regression-explicit/${want.results}`,
      use: { serviceWorkers: 'block', screenshot: 'off', trace: 'off', video: 'off' },
    });
    expect(config.expect?.timeout).toBe(want.expectTimeout);
    expect(config.reporter).toEqual([['list'], ...(want.report
      ? [['json', { outputFile: `/tmp/qa-regression-explicit/${want.report}` }]] : [])]);
    expect(createRegressionConfig(name, { CI: '1' }, RUN)).toMatchObject({ workers: 4, fullyParallel: true });

    expect(config.projects).toHaveLength(want.projects);
    expect(new Set(config.projects.map((project) => project.name)).size).toBe(want.projects);
    // Playwright silently ignores a top-level use.reducedMotion.
    for (const { use } of [config, ...config.projects]) expect(use).not.toHaveProperty('reducedMotion');
    if (want.viewports) {
      expect(config.projects.map(({ name: project, use }) => [project, `${use.viewport.width}x${use.viewport.height}`, use.contextOptions]))
        .toEqual(['chromium', 'webkit'].flatMap((browser) => want.viewports.flatMap((viewport) =>
          ['no-preference', 'reduce'].map((reducedMotion) => [
            `${browser}-${viewport.split('x')[0]}-${reducedMotion}`, viewport, { reducedMotion },
          ]))));
    }
  });

  it('switches consent-layout to the existing consent spec on request', () => {
    expect(createRegressionConfig('consent-layout', { QA_CONSENT_EXISTING: '1' }, RUN).testMatch).toBe('qa-consent.spec.js');
  });
});

describe('regression config guards', () => {
  it.each([undefined, '', 'unknown', 'constructor'])('rejects suite %j and lists the valid names', (name) => {
    expect(() => createRegressionConfig(name, {}, RUN)).toThrow(names.join(', '));
  });

  it.each(names)('rejects unsafe URLs and in-repository output for %s', (name) => {
    const { urlEnv, outputDirEnv } = regressionSuites[name];
    expect(() => createRegressionConfig(name, { [urlEnv]: 'https://example.com' }, RUN)).toThrow(/loopback/);
    expect(() => createRegressionConfig(name, { QA_PREVIEW_URL: 'https://example.com' }, RUN)).toThrow(/loopback/);
    for (const directory of [repoRoot, path.join(repoRoot, 'tests/output')]) {
      expect(() => createRegressionConfig(name, { [outputDirEnv]: directory }, RUN)).toThrow(`${outputDirEnv} must be outside the repository`);
    }
  });

  it.each(names)('only lists %s for --list', (name) => {
    expect(createRegressionConfig(name, {}, [...RUN, '--list']).reporter).toEqual([['list']]);
  });

  it.each(names)('gives each %s run its own output path without creating it', (name) => {
    const { outputDirEnv } = regressionSuites[name];
    const env = {};
    const first = createRegressionConfig(name, env, RUN);
    expect(path.dirname(first.outputDir)).toBe(env[outputDirEnv]);
    expect(existsSync(env[outputDirEnv])).toBe(false);
    // Workers inherit the runner environment and must resolve the same path.
    expect(createRegressionConfig(name, { ...env }, RUN).outputDir).toBe(first.outputDir);
    expect(createRegressionConfig(name, {}, RUN).outputDir).not.toBe(first.outputDir);
  });

  it('starts a standalone server only for footer and navigation runs without a URL', () => {
    const ports = { 'footer-targets': 4276, 'navigation-ctas': 4277 };
    for (const name of names) {
      const { webServer } = createRegressionConfig(name, {}, RUN);
      if (!ports[name]) {
        expect(webServer, name).toBeUndefined();
        continue;
      }
      expect(webServer).toMatchObject({ url: `http://127.0.0.1:${ports[name]}`, cwd: repoRoot, reuseExistingServer: false });
      expect(webServer.command).toContain(`--port ${ports[name]} --strictPort`);
      for (const urlEnv of [regressionSuites[name].urlEnv, 'QA_PREVIEW_URL']) {
        const config = createRegressionConfig(name, { [urlEnv]: 'http://127.0.0.1:3000' }, RUN);
        expect(config.webServer).toBeUndefined();
        expect(config.use.baseURL).toBe('http://127.0.0.1:3000');
      }
    }
    expect(createRegressionConfig('navigation-ctas', {}, RUN).webServer.command)
      .toMatch(/^VITE_CONVEX_URL=https:\/\/qa-navigation\.convex\.cloud VITE_SENTRY_DSN= VITE_GA_TRACKING_ID= vite build /);
  });
});

describe('Playwright config wiring', () => {
  it('reaches every config from an npm script', () => {
    const configs = readdirSync(path.join(repoRoot, 'tests/qa'))
      .filter((file) => file.endsWith('.config.js') && !file.endsWith('.vite.config.js'));
    const commands = Object.values(scripts).join('\n');
    const indirect = configs.filter((file) => !commands.includes(`-c tests/qa/${file}`));
    // The replay wrapper builds and serves its own fixture before calling Playwright.
    expect(indirect).toEqual(['qa-replay-consent.config.js']);
    expect(scripts['qa:replay-consent']).toBe('node tools/run-replay-consent-qa.js');
    expect(readFileSync(path.join(repoRoot, 'tools/run-replay-consent-qa.js'), 'utf8'))
      .toContain("'tests/qa/qa-replay-consent.config.js'");
  });

  it('gives each motion run its own output path without creating it', async ({ onTestFinished }) => {
    onTestFinished(() => {
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const outputDirs = [];
    for (let run = 0; run < 2; run += 1) {
      vi.stubEnv('QA_MOTION_OUTPUT_DIR', '');
      vi.resetModules();
      const { default: motion } = await import('../tests/qa/qa-motion.config.js');
      expect(motion.outputDir).toBe(path.join(process.env.QA_MOTION_OUTPUT_DIR, 'test-results'));
      expect(existsSync(process.env.QA_MOTION_OUTPUT_DIR)).toBe(false);
      outputDirs.push(motion.outputDir);
    }
    expect(new Set(outputDirs).size).toBe(2);
  });
});

describe('playwright --list', () => {
  let root;
  beforeAll(() => { root = mkdtempSync(path.join(os.tmpdir(), 'qa-list-test-')); });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it.each([
    ...names.map((name) => [name, 'qa-regression.config.js', []]),
    ['consent-layout', 'qa-regression.config.js', ['--shard=1/2']],
    ['consent-layout', 'qa-regression.config.js', ['--shard=2/2']],
    ['motion', 'qa-motion.config.js', []],
  ])('leaves no files behind for %s (%s %j)', (suite, config, args) => {
    const temp = path.join(root, 'tmp');
    mkdirSync(temp, { recursive: true });
    // Drop inherited QA settings so the default output path is exercised.
    const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('QA_')));
    const result = spawnSync(process.execPath, [
      path.join(repoRoot, 'node_modules/@playwright/test/cli.js'), 'test', '-c', `tests/qa/${config}`, '--list', ...args,
    ], {
      cwd: repoRoot,
      encoding: 'utf8',
      // Playwright's own transform cache also defaults to TMPDIR. Keep it apart from suite output.
      env: { ...inherited, CI: '1', QA_REGRESSION_SUITE: suite, TMPDIR: temp, PWTEST_CACHE_DIR: path.join(root, 'cache') },
    });
    expect(result.status, result.stdout + result.stderr).toBe(0);
    expect(result.stdout).toMatch(/Total: [1-9]\d* tests? in 1 file/);
    expect(readdirSync(temp)).toEqual([]);
  }, 60_000);
});
