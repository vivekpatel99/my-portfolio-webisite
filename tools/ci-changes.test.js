// @vitest-environment node
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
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
    'docs/templates/case-study.md',
    'docs/example.test.ts',
    '.agents/example.test.js',
    '.claude/example.spec.jsx',
    '.kiro/example.test.mjs',
    '.cursor/rules/example.spec.ts',
    'docs/example.js',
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

  it.each([
    ['src/App.jsx', 'docs/App.md', true],
    ['docs/Example.md', 'docs/App.md', false],
    ['docs/templates/case-study.md', null, true],
    ['docs/templates/case-study.md', 'docs/example.md', true],
    ['docs/line\nbreak.md', 'docs/example.md', false],
    ['README.md ', 'docs/example.md', true],
  ])('classifies a Git change from %s to %s', (source, destination, codeChanged) => {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-changes-'));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const env = { PATH: process.env.PATH, HOME: cwd };
    const git = (...args) => execFileSync('git', args, { cwd, env });
    git('init', '--quiet');
    git('config', 'user.name', 'CI Test');
    git('config', 'user.email', 'ci@example.com');
    git('config', 'diff.renames', 'true');
    mkdirSync(join(cwd, 'src'));
    mkdirSync(join(cwd, 'docs/templates'), { recursive: true });
    writeFileSync(join(cwd, source), 'fixture\n');
    git('add', source);
    git('commit', '-qm', 'Add fixture');
    if (destination === null) git('rm', source);
    else git('mv', source, destination);
    git('commit', '-qm', 'Remove or move fixture');

    const script = fileURLToPath(new URL('./ci-changes.js', import.meta.url));
    const output = execFileSync(process.execPath, [script], {
      cwd,
      encoding: 'utf8',
      env: { ...env, EVENT_NAME: 'pull_request', PR_BASE_REF: 'develop', PR_BASE: 'HEAD^', PR_HEAD: 'HEAD' },
    });
    expect(output.trim()).toBe(`code_changed=${codeChanged}`);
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
