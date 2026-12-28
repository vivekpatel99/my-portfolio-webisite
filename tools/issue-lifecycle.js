const blankLine = /^[ \t]*$/;
const indentedLine = /^(?: {4}| {0,3}\t)/;
const listItem = /^ {0,3}(?:[-+*]|\d{1,9}[.)])(?:[ \t]|$)/;
// Blocks that hold no paragraph: headings, rules and comments starting a line.
const nonParagraph = /^ {0,3}(?:#{1,6}(?:[ \t]|$)|<!--|[-=*_][-=*_ \t]*$)/;
const containerOrHtml = /^ {0,3}(?:[>|]|<[a-z/!?])/i;

function openingFence(line) {
  const match = line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
  return match && (match[1][0] === '~' || !match[2].includes('`')) ? match[1] : null;
}

const endsParagraph = (line) => [blankLine, listItem, nonParagraph, containerOrHtml].some((pattern) => pattern.test(line))
  || openingFence(line) !== null;

// Finds the exact-length closing backtick run, never looking past the paragraph.
function codeSpanEnd(lines, start, column, length, inParagraph) {
  for (let index = start; index < lines.length; index += 1) {
    if (index > start && (!inParagraph || endsParagraph(lines[index]))) return null;
    const offset = index === start ? column : 0;
    for (const run of lines[index].slice(offset).matchAll(/`+/g)) {
      if (run[0].length === length) return { index, column: offset + run.index + length };
    }
  }
  return null;
}

// ponytail: blockquote and list contents are not parsed as nested documents.
// Ambiguous cases keep comments active, so the PR check fails instead of
// accepting a hidden declaration. Use a Markdown parser if that is too strict.
export function issueReferences(body = '') {
  const references = { closes: [], refs: [], noIssue: false };
  const lines = (body ?? '').split(/\r?\n/);
  let fence = null;
  let inComment = false;
  let inParagraph = false;
  let inList = false;
  let span = null;
  for (const [index, rawLine] of lines.entries()) {
    if (fence) {
      const end = rawLine.match(/^ {0,3}(`{3,}|~{3,})([ \t]*)$/);
      if (end && end[1][0] === fence[0] && end[1].length >= fence.length) fence = null;
      continue;
    }
    if (span && index < span.index) continue;
    let line = '';
    let position = 0;
    if (span) {
      // Keep a backtick so text after a multiline span is not a standalone line.
      line = '`';
      position = span.column;
      span = null;
    } else if (!inComment) {
      fence = openingFence(rawLine);
      if (fence) {
        inParagraph = false;
        continue;
      }
      // Indented code cannot interrupt a paragraph, and list content is also indented.
      if (indentedLine.test(rawLine) && !inParagraph && !inList) continue;
      inList = listItem.test(rawLine) || (inList && (inParagraph || /^(?:[ \t]|$)/.test(rawLine)));
      inParagraph = !blankLine.test(rawLine) && !nonParagraph.test(rawLine);
    }
    while (position < rawLine.length) {
      if (inComment) {
        const end = rawLine.indexOf('-->', position);
        if (end === -1) break;
        inComment = false;
        position = end + 3;
      } else if (rawLine.startsWith('<!--', position)) {
        inComment = true;
        // Resume at the opening dashes because <!--> and <!---> are complete comments.
        position += 2;
      } else if (rawLine[position] === '`') {
        const length = rawLine.slice(position).match(/^`+/)[0].length;
        const end = codeSpanEnd(lines, index, position + length, length, inParagraph);
        if (end && end.index > index) {
          span = end;
          line += rawLine.slice(position);
          break;
        }
        const next = end?.column ?? position + length;
        line += rawLine.slice(position, next);
        position = next;
      } else {
        const length = rawLine[position] === '\\' ? 2 : 1;
        line += rawLine.slice(position, position + length);
        position += length;
      }
    }
    const match = line.match(/^ {0,3}(?:- )?(close[sd]?|fix(?:es|ed)?|resolve[sd]?|refs)\s*:?\s+#([1-9]\d*)\.?\s*$/i);
    if (match) {
      const key = match[1].toLowerCase() === 'refs' ? 'refs' : 'closes';
      const number = Number(match[2]);
      if (Number.isSafeInteger(number) && !references[key].includes(number)) references[key].push(number);
    }
    if (/^ {0,3}No issue:\s*\S.+$/i.test(line)) references.noIssue = true;
  }
  const conflict = references.closes.find((number) => references.refs.includes(number));
  if (conflict) throw new Error(`#${conflict} has both Closes and Refs declarations. Choose complete or partial work.`);
  if (references.noIssue && (references.closes.length || references.refs.length)) {
    throw new Error('No issue cannot be combined with Closes or Refs declarations.');
  }
  return references;
}

export async function runIssueLifecycle({ github, context, core }) {
  const repository = context.repo;
  if (context.eventName === 'pull_request') {
    const references = issueReferences(context.payload.pull_request.body);
    const numbers = [...new Set([...references.closes, ...references.refs])];
    if (!numbers.length && !references.noIssue) {
      throw new Error('Add a standalone Closes #123 for completed work, Refs #123 for partial work, or No issue: <reason>.');
    }
    for (const issue_number of numbers) {
      const { data: issue } = await github.rest.issues.get({ ...repository, issue_number });
      if (issue.pull_request) throw new Error(`#${issue_number} is a pull request, not an issue.`);
    }
    core.info('Issue references validated. No issues changed.');
    return;
  }
  if (context.eventName !== 'push' || context.payload.ref !== 'refs/heads/develop' || context.payload.deleted) return;
  const sha = context.payload.after;
  const candidates = await github.paginate(github.rest.repos.listPullRequestsAssociatedWithCommit, {
    ...repository, commit_sha: sha, per_page: 100,
  });
  let matched = false;
  for (const candidate of candidates) {
    const { data: pr } = await github.rest.pulls.get({ ...repository, pull_number: candidate.number });
    if (!pr.merged || pr.base.ref !== 'develop' || pr.merge_commit_sha !== sha
      || pr.base.repo.full_name.toLowerCase() !== `${repository.owner}/${repository.repo}`.toLowerCase()) continue;
    matched = true;
    const { repository: { pullRequest: declaration } } = await github.graphql(`
      query($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
          pullRequest(number: $number) { body lastEditedAt mergedAt }
        }
      }
    `, { owner: repository.owner, name: repository.repo, number: pr.number });
    if (declaration.lastEditedAt && declaration.lastEditedAt >= declaration.mergedAt) {
      throw new Error(`PR #${pr.number} was edited at or after merging. Verify its original issue declarations manually.`);
    }
    for (const issue_number of issueReferences(declaration.body).closes) {
      const { data: issue } = await github.rest.issues.get({ ...repository, issue_number });
      if (issue.pull_request) throw new Error(`#${issue_number} is a pull request, not an issue.`);
      if (issue.state === 'closed') continue;
      await github.rest.issues.update({ ...repository, issue_number, state: 'closed', state_reason: 'completed' });
      core.info(`Closed #${issue_number} after ${pr.html_url} merged into develop at ${sha}.`);
    }
  }
  if (!matched) throw new Error(`No merged develop PR matches commit ${sha}. Retry this workflow after checking the merge.`);
}
