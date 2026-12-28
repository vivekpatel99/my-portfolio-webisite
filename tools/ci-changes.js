import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const DOCS_ONLY_PATTERNS = [
  /^docs\//,
  /^[^/]+\.md$/i,
  /^\.agents\//,
  /^\.claude\//,
  /^\.kiro\//,
  /^\.cursor\/rules\//,
];

export const isDocsOnlyPath = (filePath) => {
  if (!filePath || typeof filePath !== 'string') return false;
  if (filePath === 'docs/templates/case-study.md' || /\.[cm]?[jt]sx?$/i.test(filePath)) return false;
  return DOCS_ONLY_PATTERNS.some((pattern) => pattern.test(filePath));
};

// Fail closed: run full CI for pushes, release PRs targeting main, empty/unknown
// diffs, or any file outside the explicit documentation/agent allowlist.
export const shouldRunFullCi = ({ eventName, baseRef, changedFiles }) => {
  if (eventName !== 'pull_request' || baseRef !== 'develop') return true;
  if (!Array.isArray(changedFiles) || changedFiles.length === 0) return true;
  return changedFiles.some((filePath) => !isDocsOnlyPath(filePath));
};

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  const eventName = process.env.EVENT_NAME ?? '';
  const baseRef = process.env.PR_BASE_REF ?? '';
  let changedFiles = [];
  if (eventName === 'pull_request' && baseRef === 'develop' && process.env.PR_BASE && process.env.PR_HEAD) {
    try {
      // Preserve both sides of renames and read filenames verbatim, including whitespace.
      const range = `${process.env.PR_BASE}...${process.env.PR_HEAD}`;
      const output = execFileSync('git', ['diff', '--name-only', '--no-renames', '-z', range], { encoding: 'utf8' });
      changedFiles = output.split('\0').filter(Boolean);
    } catch {
      changedFiles = [];
    }
  }
  const codeChanged = shouldRunFullCi({ eventName, baseRef, changedFiles });
  const line = `code_changed=${codeChanged ? 'true' : 'false'}\n`;
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, line);
  process.stdout.write(line);
}
