import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { withdrawStagedCaseStudy } from '../publication/stage-case-study-publication.js';
import { repositoryRoot } from '../publication/compile-case-studies.js';

export function parseWithdrawCliArgs(args = process.argv.slice(2)) {
  const { values } = parseArgs({
    args,
    options: {
      id: { type: 'string' },
      staged: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  if (!values.id?.trim() || values.id.startsWith('--')) throw new Error('--id requires a value');
  if (values.staged !== undefined && (!values.staged.trim() || values.staged.startsWith('--'))) {
    throw new Error('--staged requires a path');
  }

  return {
    id: values.id,
    stagedPath: path.resolve(values.staged === undefined
      ? path.join(repositoryRoot, 'publication/staged-case-study-publication.js')
      : values.staged),
  };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  let options;
  try {
    options = parseWithdrawCliArgs();
  } catch (error) {
    console.error(error.message);
    console.error('Usage: npm run case-study:withdraw -- --id story-id [--staged publication/staged-case-study-publication.js]');
    process.exitCode = 1;
  }
  if (options) {
    withdrawStagedCaseStudy(options).then((result) => {
      console.log(`${result.changed ? 'Withdrew' : 'Already withdrawn'} case study ${result.id} (${result.slug}).`);
      console.log(`Updated ${result.stagedPath}; release and deployment remain separate.`);
    }).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
