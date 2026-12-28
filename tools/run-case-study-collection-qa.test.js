// @vitest-environment node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { compileCaseStudyPublication } from '../publication/compile-case-studies.js';
import { generateCaseStudyDisplayImages } from './generate-case-study-display-images.js';
import {
  assertLocalQaEnvironment,
  assertNoBlockedRequests,
  withFixtureWorkspace,
} from './run-case-study-collection-qa.js';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('assertLocalQaEnvironment', () => {
  it.each(['true', '1', 'yes'])('throws when CI=%s', (value) => {
    expect(() => assertLocalQaEnvironment({ CI: value })).toThrow(/local-only and refused in CI/);
  });

  it('does not throw when CI is missing', () => {
    expect(() => assertLocalQaEnvironment({})).not.toThrow();
  });

  it('does not throw when CI is empty', () => {
    expect(() => assertLocalQaEnvironment({ CI: '' })).not.toThrow();
  });

  it('throws in production even without CI', () => {
    expect(() => assertLocalQaEnvironment({ NODE_ENV: 'production' })).toThrow(/local-only and refused in CI/);
  });
});

describe('assertNoBlockedRequests', () => {
  it('passes for an empty list', () => {
    expect(() => assertNoBlockedRequests([])).not.toThrow();
  });

  it('throws when any request was blocked', () => {
    expect(() => assertNoBlockedRequests(['https://telemetry.invalid/collect'])).toThrow(
      /blocked external requests/,
    );
  });
});

describe('collection QA screenshot ignore', () => {
  it('ignores screenshots under .scratch/', () => {
    execFileSync('git', ['check-ignore', '-q', '.scratch/case-study-collection-qa/desktop-20-loaded.png'], {
      cwd: repositoryRoot,
    });
  });
});

it('generates a valid JPEG thumbnail and display binding for the fixture publication', async () => {
  vi.stubEnv('CI', '');
  try {
    await withFixtureWorkspace(async (root) => {
      const { caseStudyPublicationManifest: manifest } = await import(path.join(root, 'publication/case-study-manifest.js'));
      const { caseStudyThumbnailRegistry: registry } = await import(path.join(root, 'publication/case-study-derivatives.js'));
      const { assertCaseStudyBinding } = await import(path.join(root, 'plugins/vite-plugin-case-study-publication.js'));
      const publication = compileCaseStudyPublication({ root, manifest });
      const result = await generateCaseStudyDisplayImages({ root, publication, registry, mode: 'check' });
      expect(result.bindings).toEqual([expect.objectContaining({ displayWidth: 1, displayHeight: 1 })]);
      expect(() => assertCaseStudyBinding(path.join(root, 'public'), result.bindings[0].sourcePath, {
        requireDisplay: true,
      })).not.toThrow();
    }, { eligibleCount: 3 });
  } finally {
    vi.unstubAllEnvs();
  }
});
