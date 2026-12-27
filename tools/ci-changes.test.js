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
    ['src/App.jsx', true],
    ['docs/Example.jsx', false],
  ])('classifies a Git rename from %s to docs/App.jsx using both paths', (source, codeChanged) => {
    const cwd = mkdtempSync(join(tmpdir(), 'ci-changes-'));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const env = { PATH: process.env.PATH, HOME: cwd };
    const git = (...args) => execFileSync('git', args, { cwd, env });
    git('init', '--quiet');
    git('config', 'user.name', 'CI Test');
    git('config', 'user.email', 'ci@example.com');
    git('config', 'diff.renames', 'true');
    mkdirSync(join(cwd, 'src'));
    mkdirSync(join(cwd, 'docs'));
    writeFileSync(join(cwd, source), 'export default function App() {}\n');
    git('add', source);
    git('commit', '-qm', 'Add app');
    git('mv', source, 'docs/App.jsx');
    git('commit', '-qm', 'Move app');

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
