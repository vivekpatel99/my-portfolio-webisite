import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect } from 'vitest';
import { digest } from './case-study-evidence.js';
import { caseStudyPublicationManifest } from './case-study-manifest.js';
import { repositoryRoot } from './compile-case-studies.js';

/** Read a published asset and check that its bytes match the approved digest. */
export const publishedAsset = (src) => {
  const asset = caseStudyPublicationManifest.assets?.[src];
  expect(asset?.file, src).toBe(`public${src}`);
  const bytes = readFileSync(path.join(repositoryRoot, asset.file));
  const sha256 = digest(bytes);
  expect(asset.approval.sha256, src).toBe(sha256);
  return { asset, bytes, sha256 };
};

export const publishedDigest = (src) => publishedAsset(src).sha256;
