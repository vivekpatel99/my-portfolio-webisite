// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { repositoryRoot } from '../publication/compile-case-studies.js';
import { parseDisplayImageCliArgs } from './generate-case-study-display-images.js';
import { parseStageCliArgs } from './stage-case-study-publication.js';
import { parseWithdrawCliArgs } from './withdraw-case-study.js';

const stageArgs = [
  '--candidate', 'candidate.json',
  '--sha256', 'digest',
  '--approved-by', 'Reviewer',
  '--approved-at', '2026-09-09T00:00:00Z',
  '--evidence', 'https://example.invalid/review',
];
const withdrawArgs = ['--id', 'fixture-story'];

describe('case-study CLI parsing', () => {
  it.each([
    ['stage', parseStageCliArgs, stageArgs, '--stage'],
    ['withdraw', parseWithdrawCliArgs, withdrawArgs, '--stage'],
    ['display', parseDisplayImageCliArgs, ['--check'], '--temp-dir'],
  ])('%s rejects unknown options and positionals', (_, parse, args, typo) => {
    expect(() => parse([...args, typo])).toThrow(/unknown option/i);
    expect(() => parse([...args, 'unexpected'])).toThrow(/unexpected argument/i);
  });

  it.each([
    ['stage', parseStageCliArgs, stageArgs, 'staged'],
    ['withdraw', parseWithdrawCliArgs, withdrawArgs, 'staged'],
    ['display', parseDisplayImageCliArgs, ['--check'], 'temp-directory'],
  ])('%s rejects missing, blank, and flag-like optional paths', (_, parse, args, option) => {
    expect(() => parse([...args, `--${option}`])).toThrow();
    for (const value of ['', ' \t', '--flag']) {
      expect(() => parse([...args, `--${option}=${value}`])).toThrow(new RegExp(`--${option} requires`));
    }
  });

  it('requires all staging fields and a withdrawal ID', () => {
    for (let index = 0; index < stageArgs.length; index += 2) {
      const flag = stageArgs[index];
      const otherArgs = [...stageArgs.slice(0, index), ...stageArgs.slice(index + 2)];
      expect(() => parseStageCliArgs(otherArgs)).toThrow(new RegExp(`${flag} requires`));
      for (const value of ['', ' \t', '--flag']) {
        expect(() => parseStageCliArgs([...otherArgs, `${flag}=${value}`])).toThrow(new RegExp(`${flag} requires`));
      }
    }
    for (const args of [[], ['--id='], ['--id=  '], ['--id=--flag']]) {
      expect(() => parseWithdrawCliArgs(args)).toThrow(/--id requires/);
    }
  });

  it('uses the default staging file only when --staged is omitted', () => {
    const defaultPath = path.join(repositoryRoot, 'publication/staged-case-study-publication.js');
    expect(parseStageCliArgs(stageArgs)).toEqual({
      candidatePath: path.resolve('candidate.json'),
      stagedPath: defaultPath,
      metadata: {
        candidateSha256: 'digest',
        approvedBy: 'Reviewer',
        approvedAt: '2026-09-09T00:00:00Z',
        evidence: 'https://example.invalid/review',
      },
    });
    expect(parseWithdrawCliArgs(withdrawArgs)).toEqual({ id: 'fixture-story', stagedPath: defaultPath });
    const override = '--staged=review/staged.js';
    expect(parseStageCliArgs([...stageArgs, override]).stagedPath).toBe(path.resolve('review/staged.js'));
    expect(parseWithdrawCliArgs([...withdrawArgs, override]).stagedPath).toBe(path.resolve('review/staged.js'));
  });

  it('selects one display image mode and accepts an inline temporary directory', () => {
    expect(parseDisplayImageCliArgs([])).toEqual({ mode: 'report', temporaryDirectoryParent: tmpdir() });
    expect(parseDisplayImageCliArgs(['--write', '--temp-directory=preview files'])).toEqual({
      mode: 'write', temporaryDirectoryParent: 'preview files',
    });
    expect(parseDisplayImageCliArgs(['--check']).mode).toBe('check');
    expect(() => parseDisplayImageCliArgs(['--write', '--check'])).toThrow(/either --write or --check/);
  });

  it.each(['stage-case-study-publication.js', 'withdraw-case-study.js'])('%s prints usage with --staged on parse failure', (script) => {
    const result = spawnSync(process.execPath, [fileURLToPath(new URL(script, import.meta.url)), '--typo'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/unknown option/i);
    expect(result.stderr).toMatch(/Usage:.*\[--staged publication\/staged-case-study-publication\.js\]/);
  });
});
