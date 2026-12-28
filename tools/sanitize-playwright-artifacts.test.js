import { link, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  sanitizePlaywrightArtifacts,
  sanitizePlaywrightReport, validateStagedArtifacts,
} from './sanitize-playwright-artifacts.js';
import { qaPassiveSpecs } from '../tests/qa/qa.config.js';

const fixturePath = path.resolve('tests/qa/fixtures/playwright-failure-report.json');
const temporaryDirectories = [];

async function temporaryPaths() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'horizons-qa-artifacts-test-'));
  temporaryDirectories.push(root);
  const outputDirectory = path.join(root, 'sanitized');
  return {
    rawReport: path.join(root, 'raw.json'),
    outputDirectory,
    summary: path.join(outputDirectory, 'summary.json'),
    failureResults: path.join(outputDirectory, 'failure-results.json'),
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

describe('sanitized Playwright QA artifacts', () => {
  it('reconstructs only bounded, allowlisted result fields from a hostile raw report', async () => {
    const paths = await temporaryPaths();
    await writeFile(paths.rawReport, await readFile(fixturePath, 'utf8'), 'utf8');

    const result = await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));
    const serialized = `${JSON.stringify(summary)}${JSON.stringify(failures)}`;

    expect(result.created).toBe(true);
    expect(summary).toEqual({
      schemaVersion: 1,
      runStatus: 'failed',
      runnerErrorCount: 0,
      totalAttempts: { passed: 0, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 },
      suites: [{
        suite: 'contact-validation',
        projects: [{
          project: 'preview-desktop',
          attempts: { passed: 0, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 },
        }],
      }],
    });
    expect(failures).toEqual({
      schemaVersion: 1,
      failures: [{
        suite: 'contact-validation',
        sourceLine: 53,
        testOrdinal: 1,
        project: 'preview-desktop',
        retry: 1,
        outcome: 'failed',
        durationMs: 60_000,
      }],
    });
    expect(serialized).not.toMatch(/QA_SECRET_SENTINEL|Injected title|raw stack|localStorage|trace\.zip|stdout/);
  });

  it.each([
    'preview-desktop',
    'preview-mobile',
    'preview-webkit-desktop',
    'preview-webkit-mobile',
  ])('reconstructs and validates a bounded hero OCR labels failure for %s', async (projectName) => {
    const paths = await temporaryPaths();
    const report = JSON.parse(await readFile(fixturePath, 'utf8'));
    const suite = report.suites[0];
    suite.file = 'qa-hero-ocr-labels.spec.js';
    suite.specs[0].file = 'qa-hero-ocr-labels.spec.js';
    suite.specs[0].tests[0].projectName = projectName;
    await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

    const result = await sanitizePlaywrightArtifacts({ paths });
    const staged = await validateStagedArtifacts({ paths });
    const serialized = `${await readFile(paths.summary, 'utf8')}${await readFile(paths.failureResults, 'utf8')}`;

    expect(staged).toEqual({ summary: result.summary, failureResults: result.failureResults });
    expect(staged.summary.suites).toEqual([{
      suite: 'hero-ocr-labels',
      projects: [{
        project: projectName,
        attempts: { passed: 0, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 },
      }],
    }]);
    expect(staged.failureResults.failures).toEqual([{
      suite: 'hero-ocr-labels',
      sourceLine: 53,
      testOrdinal: 1,
      project: projectName,
      retry: 1,
      outcome: 'failed',
      durationMs: 60_000,
    }]);
    expect(serialized)
      .not.toMatch(/QA_SECRET_SENTINEL|Injected title|raw stack|localStorage|trace\.zip|qa-hero-ocr-labels/);
  });

  it('keeps every local preview passive QA suite registered with the sanitizer', () => {
    const report = {
      errors: [],
      suites: qaPassiveSpecs({ environment: 'preview', localOnly: true })
        .map((file) => ({ file, specs: [] })),
    };

    expect(() => sanitizePlaywrightReport(report)).not.toThrow();
  });

  it('fails closed for an unallowlisted normalized source path or project', () => {
    const unsafeSuite = {
      errors: [],
      suites: [{
        file: 'qa-contact-live.spec.js',
        specs: [{ file: 'qa-contact-live.spec.js', line: 1, tests: [] }],
      }],
    };
    const unsafeProject = {
      errors: [],
      suites: [{
        file: 'qa-contact.spec.js',
        specs: [{ file: 'qa-contact.spec.js', line: 1, tests: [{ projectName: 'prod-live-contact-submit', results: [] }] }],
      }],
    };

    expect(() => sanitizePlaywrightReport(unsafeSuite)).toThrow('not allowlisted');
    expect(() => sanitizePlaywrightReport(unsafeProject)).toThrow('not allowlisted');
  });

  it.each(['preview-desktop', 'preview-mobile'])(
    'retains bounded cursor failures for %s without raw browser data', async (projectName) => {
      const report = JSON.parse(await readFile(fixturePath, 'utf8'));
      const suite = report.suites[0];
      suite.file = 'qa-cursor.spec.js';
      suite.specs[0].file = 'qa-cursor.spec.js';
      suite.specs[0].tests[0].projectName = projectName;

      const { summary, failureResults } = sanitizePlaywrightReport(report);
      expect(summary.runStatus).toBe('failed');
      expect(failureResults.failures[0]).toMatchObject({ suite: 'cursor-availability', project: projectName });
      expect(JSON.stringify({ summary, failureResults })).not.toMatch(/QA_SECRET_SENTINEL|Injected title|raw stack|localStorage|trace\.zip/);
    },
  );

  it.each(['preview-webkit-desktop', 'preview-webkit-mobile'])(
    'retains bounded focus failures for %s without raw browser data', async (projectName) => {
      const report = JSON.parse(await readFile(fixturePath, 'utf8'));
      const suite = report.suites[0];
      suite.file = 'qa-focus.spec.js';
      suite.specs[0].file = 'qa-focus.spec.js';
      suite.specs[0].tests[0].projectName = projectName;

      const { summary, failureResults } = sanitizePlaywrightReport(report);
      expect(summary.runStatus).toBe('failed');
      expect(failureResults.failures[0]).toMatchObject({ suite: 'focus-regressions', project: projectName });
      expect(JSON.stringify({ summary, failureResults })).not.toMatch(/QA_SECRET_SENTINEL|raw stack|trace\.zip/);
    },
  );

  it.each(['preview-desktop', 'preview-mobile'])(
    'reconstructs a bounded testimonials failure for %s and passes staged validation', async (projectName) => {
      const paths = await temporaryPaths();
      const report = JSON.parse(await readFile(fixturePath, 'utf8'));
      const suite = report.suites[0];
      suite.file = 'qa-testimonials.spec.js';
      suite.specs[0].file = 'qa-testimonials.spec.js';
      suite.specs[0].tests[0].projectName = projectName;
      await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

      const result = await sanitizePlaywrightArtifacts({ paths });
      const staged = `${await readFile(paths.summary, 'utf8')}${await readFile(paths.failureResults, 'utf8')}`;

      expect(result.summary.suites).toEqual([{
        suite: 'testimonials-carousel',
        projects: [{ project: projectName, attempts: { passed: 0, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 } }],
      }]);
      expect(result.failureResults.failures).toEqual([{
        suite: 'testimonials-carousel',
        sourceLine: 53,
        testOrdinal: 1,
        project: projectName,
        retry: 1,
        outcome: 'failed',
        durationMs: 60_000,
      }]);
      expect(staged).not.toMatch(/QA_SECRET_SENTINEL|Injected title|raw stack|localStorage|trace\.zip|qa-testimonials/);
    },
  );

  it.each([
    ['a public production project', { file: 'qa-testimonials.spec.js', projectName: 'prod-desktop' }, 'test project is not allowlisted'],
    ['a directory-qualified source', { file: 'qa/qa-testimonials.spec.js', projectName: 'preview-desktop' }, 'suite source name is not allowlisted'],
    ['a near-miss source name', { file: 'qa-testimonials.spec.ts', projectName: 'preview-desktop' }, 'suite source name is not allowlisted'],
  ])('keeps failing closed for testimonials with %s', (_description, { file, projectName }, message) => {
    const report = {
      errors: [],
      suites: [{ file, specs: [{ file, line: 1, tests: [{ projectName, results: [{ status: 'passed', duration: 1 }] }] }] }],
    };

    expect(() => sanitizePlaywrightReport(report)).toThrow(message);
  });

  it.each(['preview-desktop', 'preview-mobile'])(
    'sanitizes route recovery failures for %s without raw browser data', async (projectName) => {
      const paths = await temporaryPaths();
      const report = JSON.parse(await readFile(fixturePath, 'utf8'));
      const suite = report.suites[0];
      suite.file = 'qa-route-recovery.spec.js';
      suite.specs[0].file = 'qa-route-recovery.spec.js';
      suite.specs[0].tests[0].projectName = projectName;
      await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

      await expect(sanitizePlaywrightArtifacts({ paths })).resolves.toMatchObject({ created: true });
      const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
      const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));
      expect(summary.runStatus).toBe('failed');
      expect(failures.failures[0]).toMatchObject({ suite: 'route-recovery', project: projectName });
      expect(JSON.stringify({ summary, failures })).not.toMatch(/QA_SECRET_SENTINEL|Injected title|raw stack|localStorage|trace\.zip/);
    },
  );

  it('reconstructs a bounded hero-motion suite report without emitting hostile raw data', async () => {
    const paths = await temporaryPaths();
    const report = JSON.parse(await readFile(fixturePath, 'utf8'));
    const suite = report.suites[0];
    suite.file = 'qa-hero-motion.spec.js';
    suite.title = 'QA_SECRET_SENTINEL hero title';
    suite.specs[0].file = 'qa-hero-motion.spec.js';
    suite.specs[0].tests[0].projectName = 'preview-mobile';
    suite.specs[0].tests[0].results.push({
      status: 'passed',
      duration: 7.9,
      error: { message: 'QA_SECRET_SENTINEL', stack: 'raw stack' },
      attachments: [{ name: 'trace', path: 'trace.zip' }],
      stdout: [{ text: 'localStorage QA_SECRET_SENTINEL' }],
    });
    await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

    await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));

    expect(summary.suites).toEqual([{
      suite: 'hero-motion',
      projects: [{
        project: 'preview-mobile',
        attempts: { passed: 1, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 },
      }],
    }]);
    expect(failures.failures).toEqual([{
      suite: 'hero-motion', sourceLine: 53, testOrdinal: 1, project: 'preview-mobile', retry: 1, outcome: 'failed', durationMs: 60_000,
    }]);
    expect(`${JSON.stringify(summary)}${JSON.stringify(failures)}`)
      .not.toMatch(/QA_SECRET_SENTINEL|Injected title|hero title|raw stack|localStorage|trace\.zip|qa-hero-motion/);
  });

  it('reconstructs and validates a bounded consent suite report without emitting hostile raw data', async () => {
    const paths = await temporaryPaths();
    const report = JSON.parse(await readFile(fixturePath, 'utf8'));
    const suite = report.suites[0];
    suite.file = 'qa-consent.spec.js';
    suite.title = 'QA_SECRET_SENTINEL consent title';
    suite.specs[0].file = 'qa-consent.spec.js';
    await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

    await expect(sanitizePlaywrightArtifacts({ paths })).resolves.toMatchObject({ created: true });
    await validateStagedArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));

    expect(summary.suites).toEqual([{
      suite: 'consent',
      projects: [{
        project: 'preview-desktop',
        attempts: { passed: 0, failed: 1, skipped: 0, timed_out: 0, interrupted: 0 },
      }],
    }]);
    expect(failures.failures).toEqual([{
      suite: 'consent', sourceLine: 53, testOrdinal: 1, project: 'preview-desktop', retry: 1, outcome: 'failed', durationMs: 60_000,
    }]);
    expect(`${JSON.stringify(summary)}${JSON.stringify(failures)}`)
      .not.toMatch(/QA_SECRET_SENTINEL|Injected title|consent title|raw stack|localStorage|trace\.zip|qa-consent/);
  });

  it('removes prior upload candidates and emits nothing when no raw report exists', async () => {
    const paths = await temporaryPaths();
    await mkdir(paths.outputDirectory, { recursive: true });
    await writeFile(paths.summary, 'stale', 'utf8');
    await writeFile(paths.failureResults, 'stale', 'utf8');

    await expect(sanitizePlaywrightArtifacts({ paths })).resolves.toEqual({
      created: false,
      reason: 'raw-report-not-found',
    });
    await expect(readFile(paths.summary, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(readFile(paths.failureResults, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('supports nested reporter suites and uses bounded source lines with global test ordinals', () => {
    const nested = {
      errors: [],
      suites: [{
        file: 'qa-routes.spec.js',
        suites: [{
          file: 'qa-routes.spec.js',
          specs: [{
            file: 'qa-routes.spec.js',
            line: 47,
            tests: [{ projectName: 'preview-mobile', results: [{ status: 'failed', duration: 12 }] }],
          }, {
            file: 'qa-routes.spec.js',
            line: 60,
            tests: [{ projectName: 'preview-mobile', results: [{ status: 'timedOut', duration: 13 }] }],
          }],
        }],
      }],
    };
    expect(sanitizePlaywrightReport(nested).failureResults.failures).toEqual([
      { suite: 'routing', sourceLine: 47, testOrdinal: 1, project: 'preview-mobile', retry: 1, outcome: 'failed', durationMs: 12 },
      { suite: 'routing', sourceLine: 60, testOrdinal: 2, project: 'preview-mobile', retry: 1, outcome: 'timed_out', durationMs: 13 },
    ]);
  });

  it('records bounded runner-error evidence when Playwright has no test attempts', () => {
    expect(sanitizePlaywrightReport({ errors: [{ message: 'QA_SECRET_SENTINEL' }], suites: [] }).summary).toEqual({
      schemaVersion: 1,
      runStatus: 'runner_error',
      runnerErrorCount: 1,
      totalAttempts: { passed: 0, failed: 0, skipped: 0, timed_out: 0, interrupted: 0 },
      suites: [],
    });
  });

  it('rejects linked staging and unexpected files before anything can be uploaded', async () => {
    const paths = await temporaryPaths();
    await mkdir(paths.outputDirectory, { recursive: true });
    const source = path.join(path.dirname(paths.outputDirectory), 'source.json');
    await writeFile(source, '{}', 'utf8');
    await link(source, paths.summary);
    await writeFile(paths.failureResults, '{}', 'utf8');
    await expect(validateStagedArtifacts({ paths })).rejects.toThrow('bounded regular file');

    await rm(paths.outputDirectory, { recursive: true, force: true });
    await symlink(path.dirname(paths.outputDirectory), paths.outputDirectory);
    await expect(sanitizePlaywrightArtifacts({ paths })).rejects.toThrow('output directory must be a real directory');
  });

  it.each(['.env', 'storage-state.json', 'video.webm', 'trace.zip', 'raw.log', 'source.js', 'screenshot.png'])(
    'rejects unexpected staged file %s',
    async (unexpectedName) => {
      const paths = await temporaryPaths();
      await writeFile(paths.rawReport, await readFile(fixturePath, 'utf8'), 'utf8');
      await sanitizePlaywrightArtifacts({ paths });
      await writeFile(path.join(paths.outputDirectory, unexpectedName), 'QA_SECRET_SENTINEL', 'utf8');

      await expect(validateStagedArtifacts({ paths })).rejects.toThrow('unexpected file');
    },
  );

  it('rejects a symlinked raw report before parsing it', async () => {
    const paths = await temporaryPaths();
    await symlink(fixturePath, paths.rawReport);

    await expect(sanitizePlaywrightArtifacts({ paths })).rejects.toThrow('raw report is not a bounded regular file');
  });

  it('rejects a tampered reconstructed document before upload', async () => {
    const paths = await temporaryPaths();
    await writeFile(paths.rawReport, await readFile(fixturePath, 'utf8'), 'utf8');
    await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    summary.untrustedTitle = 'QA_SECRET_SENTINEL';
    await writeFile(paths.summary, JSON.stringify(summary), 'utf8');

    await expect(validateStagedArtifacts({ paths })).rejects.toThrow('bounded schema');
  });

  it.each([
    ['a forged passing run status', (summary) => { summary.runStatus = 'passed'; }],
    ['totals that omit the failing attempt', (summary) => { summary.totalAttempts.failed = 0; }],
    ['a failure result for an absent profile', (_summary, failures) => { failures.failures[0].project = 'preview-mobile'; }],
    ['a missing failure result', (_summary, failures) => { failures.failures = []; }],
  ])('rejects schema-valid tampering: %s', async (_description, tamper) => {
    const paths = await temporaryPaths();
    await writeFile(paths.rawReport, await readFile(fixturePath, 'utf8'), 'utf8');
    await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));
    tamper(summary, failures);
    await Promise.all([
      writeFile(paths.summary, JSON.stringify(summary), 'utf8'),
      writeFile(paths.failureResults, JSON.stringify(failures), 'utf8'),
    ]);

    await expect(validateStagedArtifacts({ paths })).rejects.toThrow('semantically inconsistent');
  });

  it('rejects duplicate schema-valid failure attempts even when counts are adjusted', async () => {
    const paths = await temporaryPaths();
    await writeFile(paths.rawReport, await readFile(fixturePath, 'utf8'), 'utf8');
    await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    const failures = JSON.parse(await readFile(paths.failureResults, 'utf8'));
    summary.totalAttempts.failed = 2;
    summary.suites[0].projects[0].attempts.failed = 2;
    failures.failures.push({ ...failures.failures[0], durationMs: 12 });
    await Promise.all([
      writeFile(paths.summary, JSON.stringify(summary), 'utf8'),
      writeFile(paths.failureResults, JSON.stringify(failures), 'utf8'),
    ]);

    await expect(validateStagedArtifacts({ paths })).rejects.toThrow('semantically inconsistent');
  });

  it('accepts more than 3,000 total attempts across suites', async () => {
    const paths = await temporaryPaths();
    const files = ['qa-routes.spec.js', 'qa-contact.spec.js'];
    const test = {
      projectName: 'preview-desktop',
      results: Array.from({ length: 3 }, () => ({ status: 'passed', duration: 1 })),
    };
    const report = {
      errors: [],
      suites: files.map((file) => ({ file, specs: [{ file, line: 1, tests: Array(600).fill(test) }] })),
    };
    await writeFile(paths.rawReport, JSON.stringify(report), 'utf8');

    const result = await sanitizePlaywrightArtifacts({ paths });
    const staged = await validateStagedArtifacts({ paths });

    expect(staged).toEqual({ summary: result.summary, failureResults: result.failureResults });
    expect(staged.summary.totalAttempts.passed).toBe(3_600);
    expect(staged.summary.suites.map((suite) => suite.projects[0].attempts.passed)).toEqual([1_800, 1_800]);
  });

  it.each([
    ['mixed outcomes above the per-project ceiling', { passed: 1_501, skipped: 1_500 }, 'sanitized project'],
    ['the global ceiling in one project', { passed: 288_000 }, 'sanitized project'],
    ['totals above the global ceiling', { passed: 288_001 }, 'sanitized summary'],
  ])('rejects consistent staged counts with %s', async (_description, counts, document) => {
    const paths = await temporaryPaths();
    const file = 'qa-routes.spec.js';
    await writeFile(paths.rawReport, JSON.stringify({
      errors: [],
      suites: [{ file, specs: [{ file, line: 1, tests: [{ projectName: 'preview-desktop', results: [{ status: 'passed', duration: 1 }] }] }] }],
    }), 'utf8');
    await sanitizePlaywrightArtifacts({ paths });
    const summary = JSON.parse(await readFile(paths.summary, 'utf8'));
    Object.assign(summary.totalAttempts, counts);
    Object.assign(summary.suites[0].projects[0].attempts, counts);
    await writeFile(paths.summary, JSON.stringify(summary), 'utf8');

    await expect(validateStagedArtifacts({ paths })).rejects.toThrow(`${document} does not match the bounded schema`);
  });
});
