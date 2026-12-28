import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { stageReviewedCaseStudyCandidate } from '../publication/stage-case-study-publication.js';
import { repositoryRoot } from '../publication/compile-case-studies.js';

export function parseStageCliArgs(args = process.argv.slice(2)) {
  const { values } = parseArgs({
    args,
    options: {
      candidate: { type: 'string' },
      sha256: { type: 'string' },
      'approved-by': { type: 'string' },
      'approved-at': { type: 'string' },
      evidence: { type: 'string' },
      staged: { type: 'string' },
    },
    strict: true,
    allowPositionals: false,
  });
  for (const name of ['candidate', 'sha256', 'approved-by', 'approved-at', 'evidence', 'staged']) {
    const value = values[name];
    if (name === 'staged' && value === undefined) continue;
    if (!value?.trim() || value.startsWith('--')) throw new Error(`--${name} requires a value`);
  }

  return {
    candidatePath: path.resolve(values.candidate),
    stagedPath: path.resolve(values.staged === undefined
      ? path.join(repositoryRoot, 'publication/staged-case-study-publication.js')
      : values.staged),
    metadata: {
      candidateSha256: values.sha256,
      approvedBy: values['approved-by'],
      approvedAt: values['approved-at'],
      evidence: values.evidence,
    },
  };
}

const isMain = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  let options;
  try {
    options = parseStageCliArgs();
  } catch (error) {
    console.error(error.message);
    console.error('Usage: npm run case-study:stage -- --candidate .case-study-preview/candidate.json --sha256 DIGEST --approved-by Viv --approved-at 2026-09-09T00:00:00Z --evidence https://example.invalid/review [--staged publication/staged-case-study-publication.js]');
    process.exitCode = 1;
  }
  if (options) {
    stageReviewedCaseStudyCandidate(options).then((result) => {
      console.log(`Staged ${result.affected.length} reviewed case stud${result.affected.length === 1 ? 'y' : 'ies'} from candidate ${result.candidateSha256}.`);
      console.log(`Affected identities: ${result.affected.map(({ id, slug }) => `${id} (${slug})`).join(', ')}.`);
      console.log(`Updated ${result.stagedPath}; release and deployment remain separate.`);
    }).catch((error) => {
      console.error(error.message);
      process.exitCode = 1;
    });
  }
}
