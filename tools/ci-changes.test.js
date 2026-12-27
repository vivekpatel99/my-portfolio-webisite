// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { isDocsOnlyPath, shouldRunFullCi } from './ci-changes.js';

describe('CI path filtering', () => {
  it.each([
    'docs/git-workflow.md',
    'docs/qa/report.png',
    'README.md',
    'CLAUDE.md',
    '.agents/skills/task-delivery/SKILL.md',
    '.claude/skills/ponytail/SKILL.md',
    '.cursor/rules/ponytail.mdc',
    '.kiro/steering/handoff.md',
  ])('classifies %s as docs/agent-only', (filePath) => {
    expect(isDocsOnlyPath(filePath)).toBe(true);
  });

  it.each([
    'src/App.jsx',
    'tools/ci-changes.js',
    '.github/workflows/ci.yml',
    'package.json',
    'public/sitemap.xml',
    'publication/case-study-manifest.js',
    '.cursor/skills/proposal-linking/map.test.js',
    'tests/qa/qa.config.js',
  ])('requires full CI for %s', (filePath) => {
    expect(isDocsOnlyPath(filePath)).toBe(false);
  });

  it('skips code suites only for docs-only PRs targeting develop', () => {
    expect(shouldRunFullCi({
      eventName: 'pull_request',
      baseRef: 'develop',
      changedFiles: ['docs/git-workflow.md', 'README.md'],
    })).toBe(false);
  });

  it('fails closed for pushes, PRs targeting main, empty diffs, or mixed changes', () => {
    expect(shouldRunFullCi({ eventName: 'push', baseRef: 'develop', changedFiles: ['README.md'] })).toBe(true);
    expect(shouldRunFullCi({ eventName: 'pull_request', baseRef: 'main', changedFiles: ['README.md'] })).toBe(true);
    expect(shouldRunFullCi({ eventName: 'pull_request', baseRef: 'develop', changedFiles: [] })).toBe(true);
    expect(shouldRunFullCi({
      eventName: 'pull_request',
      baseRef: 'develop',
      changedFiles: ['docs/git-workflow.md', 'src/App.jsx'],
    })).toBe(true);
  });
});
