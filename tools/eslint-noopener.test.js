// @vitest-environment node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function lint(code) {
  const eslint = new ESLint({ cwd: repoRoot });
  const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, 'src/LinkFixture.jsx') });
  return result.messages.map((message) => message.message).join('\n');
}

describe('external link lint', () => {
  it('rejects target=_blank without rel and names the replacement', async () => {
    const messages = await lint('export default function LinkFixture(){ return <a href="https://example.com" target="_blank">Example</a>; }\n');
    expect(messages).toMatch(/noopener noreferrer/);
    expect(messages).toMatch(/Use this instead:/);
  });

  it('accepts rel="noopener noreferrer"', async () => {
    const messages = await lint('export default function LinkFixture(){ return <a href="https://example.com" target="_blank" rel="noopener noreferrer">Example</a>; }\n');
    expect(messages).toBe('');
  });
});
