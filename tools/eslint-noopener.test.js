// @vitest-environment node
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint();

async function lint(attributes) {
  const [result] = await eslint.lintText(
    `export function LinkFixture({ url }) { return <a ${attributes}>Example</a>; }`,
    { filePath: 'src/LinkFixture.jsx' },
  );
  return result.messages;
}

describe('external link lint', () => {
  it.each([
    'href="https://example.com" target="_blank"',
    'href="//example.com" target="_blank" rel="noopener"',
    'href="https://example.com" target="_blank" rel="noreferrer"',
    'href={url} target="_blank"',
    'href={url} target={url ? "_blank" : "_self"}',
  ])('rejects %s and names the replacement', async (attributes) => {
    expect(await lint(attributes)).toContainEqual(expect.objectContaining({
      ruleId: 'portfolio/safe-target-blank',
      severity: 2,
      message: expect.stringContaining('Use this instead: Add rel="noopener noreferrer"'),
    }));
  });

  it.each([
    'href="https://example.com" target="_blank" rel="noopener noreferrer"',
    'href={url} target="_blank" rel="noreferrer noopener"',
    'href="/contact" target="_blank"',
    'href={url}',
  ])('accepts %s', async (attributes) => {
    expect(await lint(attributes)).toEqual([]);
  });
});
