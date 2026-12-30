// @vitest-environment node
import { ESLint } from 'eslint';
import { expect, it } from 'vitest';
import { hints } from './eslint-hints.js';

const eslint = new ESLint();

it.each([
  ['rules-of-hooks', 2, 'if (value) useEffect(() => {}, []);'],
  ['exhaustive-deps', 1, 'useEffect(() => { console.log(value); }, []);'],
  ['immutability', 2, 'value.count = 1;'],
])('keeps the severity and hint for react-hooks/%s', async (name, severity, body) => {
  const [result] = await eslint.lintText(
    `import { useEffect } from 'react';
     export function Example({ value }) { ${body} return <span>{value.count}</span>; }`,
    { filePath: 'src/Example.jsx' },
  );
  const ruleId = `react-hooks/${name}`;
  expect(result.messages).toContainEqual(expect.objectContaining({
    ruleId,
    severity,
    message: expect.stringContaining(`Use this instead: ${hints[ruleId]}`),
  }));
});
