import { existsSync, mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const previewRoot = path.join(repositoryRoot, '.case-study-preview');

const within = (root, target) => {
  const relative = path.relative(root, target);
  return !(path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`));
};

export const assertLocalPreviewDirectory = (directory) => {
  const resolved = path.resolve(directory);
  let parent = resolved;
  while (!existsSync(parent)) {
    const next = path.dirname(parent);
    if (next === parent) break;
    parent = next;
  }
  const effective = path.resolve(realpathSync(parent), path.relative(parent, resolved));
  if (!within(previewRoot, effective)) throw new Error(`Preview output must stay under ${previewRoot}; refusing ${resolved}`);
  mkdirSync(previewRoot, { recursive: true });
  if (realpathSync(previewRoot) !== previewRoot) throw new Error('Preview root must be a real ignored directory');
  mkdirSync(effective, { recursive: true });
  if (!within(previewRoot, realpathSync(effective))) throw new Error('Preview output must not escape its ignored directory');
  return effective;
};

export { previewRoot };
