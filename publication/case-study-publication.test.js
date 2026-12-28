// @vitest-environment node
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { caseStudyPublicationManifest } from './case-study-manifest.js';
import { compileCaseStudyPublication, renderPublicCaseStudyModule, sortCaseStudiesByCompletion } from './compile-case-studies.js';
import { selectOngoingCaseStudies } from '../src/lib/caseStudyCollection.js';
import { assertApproval, BASELINE_COMMIT, digest } from './case-study-evidence.js';
import { mergeCaseStudyManifest } from './case-study-manifest-merge.js';
import * as publicCaseStudies from './public-case-studies.js';
import { deploymentHtaccess } from '../plugins/vite-plugin-case-study-publication.js';

const fixtureProcesses = new Map();
const stopFixtureProcess = (child) => {
  if (!child.pid) return;
  if (process.platform === 'win32') child.kill('SIGTERM');
  else {
    try { process.kill(-child.pid, 'SIGTERM'); } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
};

const runFixtureCommand = (command, args, { timeout, ...options }) => new Promise((resolve, reject) => {
  const child = spawn(command, args, {
    ...options,
    stdio: 'pipe',
    detached: process.platform !== 'win32',
  });
  const processes = fixtureProcesses.get(options.cwd) ?? new Set();
  fixtureProcesses.set(options.cwd, processes);
  processes.add(child);
  const stdout = [];
  const stderr = [];
  child.stdout.on('data', (chunk) => stdout.push(chunk));
  child.stderr.on('data', (chunk) => stderr.push(chunk));
  child.once('error', (error) => {
    clearTimeout(timer);
    reject(error);
  });
  child.once('close', (code, signal) => {
    processes.delete(child);
    if (processes.size === 0) fixtureProcesses.delete(options.cwd);
    clearTimeout(timer);
    if (code === 0) resolve(Buffer.concat(stdout).toString('utf8'));
    else {
      const error = new Error(`Command failed${signal ? ` (${signal})` : ''}: ${command} ${args.join(' ')}\n${Buffer.concat(stdout).toString('utf8')}\n${Buffer.concat(stderr).toString('utf8')}`);
      error.code = code;
      error.signal = signal;
      reject(error);
    }
  });
  const timer = setTimeout(() => {
    // npm spawns Vite and the generators; stop the entire fixture command tree.
    stopFixtureProcess(child);
  }, timeout);
});

const outputDirectories = [];
afterEach(() => outputDirectories.splice(0).forEach((directory) => rmSync(directory, { recursive: true, force: true })));

const explicitApproval = (sha256) => ({ kind: 'explicit', sha256, approvedBy: 'Viv', approvedAt: '2026-09-08T00:00:00Z', evidence: 'https://example.invalid/approval/43' });
const unitAssetPath = '/assets/case-studies/fixture-unit.webp';
const unitAssetBytes = Buffer.from('UklGRiYAAABXRUJQVlA4IBoAAAAwAQCdASoBAAEAAQAaJaQAA3AA/v5HgAAAAA==', 'base64');
const fixtureContent = (id) => ({
  title: `${id} title`, cardTitle: `${id} card`, category: 'Fixture', summary: `${id} summary`,
  projectStatus: 'completed', completedAt: '2026-08',
  challenge: `${id} challenge`, solution: `${id} solution`, outcome: `${id} outcome`,
  stats: [{ value: 1, suffix: '', label: `${id} stat`, description: `${id} statistic` }],
  image: { src: unitAssetPath, alt: `${id} image` },
  gallery: [{ src: unitAssetPath, alt: `${id} gallery` }],
  stack: ['Fixture'], externalLinks: [{ label: `${id} link`, claimRef: `${id}.external` }],
});
const fixtureRecord = (id) => {
  const content = fixtureContent(id);
  const record = { id, slug: id, status: 'published', content, claimRefs: { summary: `${id}.summary`, outcome: `${id}.outcome`, stats: [`${id}.stats.0`] } };
  record.approval = explicitApproval(digest({ id: record.id, slug: record.slug, content: record.content }));
  return record;
};
const unitRoots = new WeakMap();
const manifestCopy = () => {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), 'case-study-unit-fixture-'));
  outputDirectories.push(root);
  const assetDirectory = path.join(root, 'public/assets/case-studies');
  mkdirSync(assetDirectory, { recursive: true });
  writeFileSync(path.join(assetDirectory, 'fixture-unit.webp'), unitAssetBytes);
  const manifest = structuredClone(caseStudyPublicationManifest);
  manifest.assets = {
    [unitAssetPath]: {
      file: 'public/assets/case-studies/fixture-unit.webp',
      approval: explicitApproval(digest(unitAssetBytes)),
    },
  };
  const records = [fixtureRecord('fixture-one'), fixtureRecord('fixture-two')];
  manifest.records = records;
  for (const record of records) {
    const claim = (id, placement, value, type = 'content') => {
      const entry = { type, recordId: record.id, placement, value };
      entry.approval = explicitApproval(digest({ id, type: entry.type, recordId: entry.recordId, placement: entry.placement, value: entry.value }));
      manifest.claims[id] = entry;
    };
    claim(`${record.id}.summary`, 'summary', record.content.summary);
    claim(`${record.id}.outcome`, 'outcome', record.content.outcome);
    claim(`${record.id}.stats.0`, 'stats.0', record.content.stats[0]);
    claim(`${record.id}.external`, 'externalLinks.0', 'https://example.invalid/service', 'external-link');
  }
  unitRoots.set(manifest, root);
  return manifest;
};
const compileFixture = (manifest) => compileCaseStudyPublication({ manifest, root: unitRoots.get(manifest) });
const outputFiles = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(directory, entry.name);
  return entry.isDirectory() ? outputFiles(file) : [file];
});
const validFixturePng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const validFixtureWebp = Buffer.from('UklGRiYAAABXRUJQVlA4IBoAAAAwAQCdASoBAAEAAQAaJaQAA3AA/v5HgAAAAA==', 'base64');
const validFixtureJpeg = readFileSync('public/assets/case-studies/n8n-openai-data-extraction-e6fbcc7caa954b217adfa063990d460059e44d08808ad85c9e8988418920104c-thumb-bd1dc61ef269.jpg');

const fixtureDerivativeSources = new Map();
const writeFixtureDerivativeRegistry = async (directory) => {
  const sources = JSON.parse(await runFixtureCommand('node', ['--input-type=module', '-e', `
import { readFileSync } from 'node:fs';
import { compileCaseStudyPublication } from './publication/compile-case-studies.js';
import { digest } from './publication/case-study-evidence.js';
import { caseStudyImageSources } from './tools/generate-case-study-display-images.js';
const sources = caseStudyImageSources(compileCaseStudyPublication()).map((src) => [src, digest(readFileSync('public' + src))]);
process.stdout.write(JSON.stringify(sources));
`], { cwd: directory, encoding: 'utf8', timeout: 20_000 }));
  const prepared = fixtureDerivativeSources.get(directory);
  // Withdrawals can reuse validated bindings; new paths or bytes need regeneration.
  // npm run build still regenerates/checks every published derivative each time.
  let registry;
  if (prepared && sources.every(([src, sha256]) => prepared.sources.get(src) === sha256)) {
    registry = Object.fromEntries(sources.map(([src]) => [src, prepared.registry[src]]));
  } else {
    const assetDirectory = path.join(directory, 'public/assets/case-studies');
    const thumbnailSha256 = digest(validFixtureJpeg);
    const thumbnailPath = `/assets/case-studies/fixture-thumb-${thumbnailSha256.slice(0, 12)}.jpg`;
    writeFileSync(path.join(assetDirectory, path.basename(thumbnailPath)), validFixtureJpeg);
    const generated = JSON.parse(await runFixtureCommand('node', [
      path.join(directory, 'tools/generate-case-study-display-images.js'),
      '--write',
    ], { cwd: directory, encoding: 'utf8', stdio: 'pipe', timeout: 60_000 }));
    registry = Object.fromEntries(generated.bindings.map((binding) => [
      binding.sourcePath,
      {
        src: thumbnailPath,
        sourceSha256: binding.sourceSha256,
        thumbnailSha256,
        display: {
          src: binding.displayPath,
          sha256: binding.displaySha256,
          width: binding.displayWidth,
          height: binding.displayHeight,
        },
      },
    ]));
  }
  fixtureDerivativeSources.set(directory, { sources: new Map(sources), registry });
  writeFileSync(path.join(directory, 'publication/case-study-derivatives.js'), `export const caseStudyThumbnailRegistry = Object.freeze(${JSON.stringify(registry, null, 2)});\n`);
  const browserRegistry = Object.fromEntries(Object.entries(registry).map(([sourcePath, entry]) => [sourcePath, { src: entry.src, display: { src: entry.display.src } }]));
  writeFileSync(path.join(directory, 'src/lib/caseStudyThumbnails.js'), `
export const caseStudyThumbnailRegistry = Object.freeze(${JSON.stringify(browserRegistry, null, 2)});
export const galleryThumbnailSrc = (item) => {
  const derivative = caseStudyThumbnailRegistry[item?.src] || caseStudyThumbnailRegistry[item?.poster];
  return derivative?.src || item?.poster || item?.src;
};
export const caseStudyDisplaySrc = (item) => {
  const derivative = caseStudyThumbnailRegistry[item?.src] || caseStudyThumbnailRegistry[item?.poster];
  return derivative?.display?.src || item?.src || item?.poster;
};
`);
};

function buildFixture(onTestFinished, { publicationOnly = false } = {}) {
  const directory = mkdtempSync(path.join(realpathSync(tmpdir()), 'case-study-publication-fixture-'));
  onTestFinished(async () => {
    await Promise.all([...(fixtureProcesses.get(directory) ?? [])].map((child) => new Promise((resolve) => {
      child.once('close', resolve);
      stopFixtureProcess(child);
    })));
    fixtureDerivativeSources.delete(directory);
    rmSync(directory, { recursive: true, force: true });
  });
  for (const source of ['src', 'public', 'publication', 'plugins', 'tools', 'convex']) cpSync(source, path.join(directory, source), { recursive: true });
  writeFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'export const stagedCaseStudyPublication = { "records": [], "claims": {}, "assets": {} };\n');
  const assetDirectory = path.join(directory, 'public/assets/case-studies');
  rmSync(assetDirectory, { recursive: true, force: true });
  mkdirSync(assetDirectory, { recursive: true });
  writeFileSync(path.join(assetDirectory, 'fixture-approved.webp'), validFixtureWebp);
  writeFileSync(path.join(assetDirectory, 'obsolete-approved.webp'), 'OBSOLETE_FIXTURE_ASSET');
  writeFileSync(path.join(directory, 'publication/case-study-featured.js'), "export const featuredCaseStudySlugs = ['fixture-case-study', 'text-story-one', 'text-story-two'];\n");
  for (const source of ['index.html', 'package.json', 'vite.config.js', 'vitest.config.ts']) cpSync(source, path.join(directory, source));
  // Fixture runners share dependencies, but never their transform/results caches.
  const testConfig = path.join(directory, 'vitest.config.ts');
  writeFileSync(testConfig, readFileSync(testConfig, 'utf8').replace('defineConfig({', "defineConfig({ cacheDir: path.join(__dirname, '.vitest-cache'),"));
  if (publicationOnly) {
    // These lifecycle cases exercise publication, not unrelated application code.
    // The publish/withdraw case below still builds the complete SPA twice.
    const index = path.join(directory, 'index.html');
    writeFileSync(index, readFileSync(index, 'utf8').replace('/src/main.jsx', '/src/publication-fixture-entry.js'));
    writeFileSync(path.join(directory, 'src/publication-fixture-entry.js'), `
import * as caseStudies from './data/caseStudies.js';
import * as thumbnails from './lib/caseStudyThumbnails.js';
window.publicationFixture = { caseStudies, thumbnails };
`);
  }
  symlinkSync(path.join(process.cwd(), 'node_modules'), path.join(directory, 'node_modules'));
  return directory;
}

const runPublicationBuild = async (directory) => {
  await writeFixtureDerivativeRegistry(directory);
  return runFixtureCommand('npm', ['run', 'build'], {
    cwd: directory,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: 60_000,
    killSignal: 'SIGTERM',
  });
};
const runAffectedTests = (directory) => runFixtureCommand(path.join(directory, 'node_modules/.bin/vitest'), [
  'run',
  // The outer runner's worker limit does not apply to this child Vitest process.
  '--maxWorkers=2',
  'src/data/caseStudies.test.js',
  'tools/case-study-route-integrity.test.js',
  'src/components/Portfolio.test.jsx',
  'src/pages/Project.test.jsx',
], {
  cwd: directory,
  encoding: 'utf8',
  stdio: 'pipe',
  timeout: 20_000,
  killSignal: 'SIGTERM',
});

const runCaseStudyPrepare = (directory, sourceFiles) => runFixtureCommand('node', [
  path.join(directory, 'tools/prepare-case-study.js'),
  ...sourceFiles.flatMap((source) => ['--source', source]),
], { cwd: directory, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });

const runCaseStudyStageWithDigest = (directory, candidatePath, candidateSha256) => {
  return runFixtureCommand('node', [
    path.join(directory, 'tools/stage-case-study-publication.js'),
    '--candidate', candidatePath,
    '--sha256', candidateSha256,
    '--approved-by', 'Fixture reviewer',
    '--approved-at', '2026-09-09T00:00:00Z',
    '--evidence', 'https://example.invalid/review/cs03',
  ], { cwd: directory, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });
};
const runCaseStudyStage = (directory, candidatePath) => runCaseStudyStageWithDigest(directory, candidatePath, digest(readFileSync(candidatePath)));
const runCaseStudyWithdraw = (directory, id) => runFixtureCommand('node', [
  path.join(directory, 'tools/withdraw-case-study.js'), '--id', id,
], { cwd: directory, encoding: 'utf8', stdio: 'pipe', timeout: 20_000 });

const fixtureManifestSetup = `
const [{ createHash: fixtureCreateHash }, { readFileSync: fixtureReadFileSync }] = await Promise.all([import('node:crypto'), import('node:fs')]);
const fixtureDigest = (value) => fixtureCreateHash('sha256').update(JSON.stringify(value)).digest('hex');
const fixtureApproval = (sha256) => ({ kind: 'explicit', sha256, approvedBy: 'Fixture', approvedAt: '2026-09-08T00:00:00Z', evidence: 'https://example.invalid/approval/fixture' });
const fixtureContent = {
  title: 'Fixture Case Study', cardTitle: 'Fixture Case Study', category: 'Fixture',
  summary: 'Fixture summary.', challenge: 'Fixture challenge.', solution: 'Fixture solution.', outcome: 'Fixture outcome.',
  stats: [{ value: 1, suffix: '', label: 'Fixture stat', description: 'Fixture statistic.' }],
  image: { src: '/assets/case-studies/fixture-approved.webp', alt: 'Fixture image.' },
  gallery: [{ src: '/assets/case-studies/fixture-approved.webp', alt: 'Fixture gallery image.' }],
  stack: ['Fixture'], externalLinks: [],
};
const fixtureId = 'fixture-case-study';
caseStudyPublicationManifest.assets = {
  '/assets/case-studies/fixture-approved.webp': {
    file: 'public/assets/case-studies/fixture-approved.webp',
    approval: fixtureApproval(fixtureCreateHash('sha256').update(fixtureReadFileSync('public/assets/case-studies/fixture-approved.webp')).digest('hex')),
  },
};
const fixtureClaim = (placement, value) => {
  const id = fixtureId + '.' + placement;
  const claim = { type: 'content', recordId: fixtureId, placement, value };
  claim.approval = fixtureApproval(fixtureDigest({ id, type: claim.type, recordId: claim.recordId, placement: claim.placement, value: claim.value }));
  caseStudyPublicationManifest.claims[id] = claim;
  return id;
};
const fixtureRecord = { id: fixtureId, slug: fixtureId, status: 'published', content: fixtureContent, claimRefs: {
  summary: fixtureClaim('summary', fixtureContent.summary),
  outcome: fixtureClaim('outcome', fixtureContent.outcome),
  stats: [fixtureClaim('stats.0', fixtureContent.stats[0])],
} };
fixtureRecord.approval = fixtureApproval(fixtureDigest({ id: fixtureRecord.id, slug: fixtureRecord.slug, content: fixtureRecord.content }));
const articleStories = ['text-story-one', 'text-story-two'].map((id) => ({
  id, slug: id, title: id + ' title', summary: id + ' summary',
  sections: [
    { key: 'problem', heading: 'The problem', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: id + ' problem' }] }] },
    { key: 'built', heading: 'What I built', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: id + ' build' }] }] },
    { key: 'outcome', heading: 'The outcome', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: id + ' outcome' }] }] },
  ],
}));
const articleRecords = articleStories.map((story) => {
  const summaryRef = story.id + '.summary';
  const outcomeRef = story.id + '.outcome';
  const content = { title: story.title, summary: story.summary, projectStatus: 'completed', completedAt: '2026-08', sections: story.sections };
  caseStudyPublicationManifest.claims[summaryRef] = { type: 'content', recordId: story.id, placement: 'summary', value: story.summary, approval: fixtureApproval(fixtureDigest({ id: summaryRef, type: 'content', recordId: story.id, placement: 'summary', value: story.summary })) };
  caseStudyPublicationManifest.claims[outcomeRef] = { type: 'content', recordId: story.id, placement: 'outcome', value: story.sections[2], approval: fixtureApproval(fixtureDigest({ id: outcomeRef, type: 'content', recordId: story.id, placement: 'outcome', value: story.sections[2] })) };
  const record = { id: story.id, slug: story.slug, status: 'published', variant: 'article', content, claimRefs: { summary: summaryRef, outcome: outcomeRef } };
  record.approval = fixtureApproval(fixtureDigest({ id: record.id, slug: record.slug, content }));
  return record;
});
caseStudyPublicationManifest.records.splice(0, caseStudyPublicationManifest.records.length, fixtureRecord, ...articleRecords);
`;

describe('case-study publication boundary', () => {
  it('omits the direct email export from both public modules', async () => {
    const rendered = renderPublicCaseStudyModule([]);
    const module = await import(`data:text/javascript;base64,${Buffer.from(rendered).toString('base64')}`);
    expect(module).not.toHaveProperty('directEmailHref');
    expect(publicCaseStudies).not.toHaveProperty('directEmailHref');
  });

  it.each([undefined, '', 123])('requires string approval hashes and rejects %s', (sha256) => {
    const explicit = {
      kind: 'explicit', sha256, approvedBy: 'Fixture',
      approvedAt: '2026-09-09T00:00:00Z', evidence: 'https://example.invalid/review',
    };
    const retained = {
      kind: 'baseline-retention', sha256, baselineCommit: BASELINE_COMMIT,
      authorization: 'Issue #43 unchanged-content retention authorization',
    };
    expect(() => assertApproval(explicit, sha256, undefined, 'record')).toThrow(/requires explicit approval/);
    expect(() => assertApproval(retained, sha256, sha256, 'record')).toThrow(/not an exact baseline retention/);
    expect(() => assertApproval(retained, 'expected', sha256, 'record')).toThrow(/not an exact baseline retention/);
  });

  it('rejects null asset stores in both manifest inputs', () => {
    const store = { records: [], claims: {} };
    expect(() => mergeCaseStudyManifest({ ...store, assets: null }, store)).toThrow(/Baseline manifest/);
    expect(() => mergeCaseStudyManifest(store, { ...store, assets: null })).toThrow(/Staged publication store/);
  });

  it('generates one completed-only collection set for browser consumers', async () => {
    const rendered = renderPublicCaseStudyModule([
      { id: 'recently-published-older-project', slug: 'recently-published-older-project', projectStatus: 'completed', completedAt: '2024-02' },
      { id: 'older-published-newer-project', slug: 'older-published-newer-project', projectStatus: 'completed', completedAt: '2026-08' },
      { id: 'ongoing-story', slug: 'ongoing-story', projectStatus: 'ongoing' },
    ], ['recently-published-older-project', 'older-published-newer-project']);
    const module = await import(`data:text/javascript;base64,${Buffer.from(rendered).toString('base64')}`);
    expect(module.caseStudies.map(({ id }) => id)).toEqual([
      'recently-published-older-project', 'older-published-newer-project', 'ongoing-story',
    ]);
    expect(module.eligibleCaseStudies.map(({ id }) => id)).toEqual([
      'recently-published-older-project', 'older-published-newer-project',
    ]);
    expect(module.collectionCaseStudies.map(({ id }) => id)).toEqual([
      'older-published-newer-project', 'recently-published-older-project',
    ]);
    expect(module.otherWorkCaseStudies).toEqual([]);
    expect(module.eligibleCaseStudyCount).toBe(2);
    expect(module.featuredCaseStudies.map(({ id }) => id)).toEqual([
      'recently-published-older-project', 'older-published-newer-project',
    ]);
    expect(module.ongoingCaseStudies.map(({ id }) => id)).toEqual(['ongoing-story']);
    expect(module.getCaseStudyBySlug('ongoing-story')?.projectStatus).toBe('ongoing');
    expect(module.caseStudySlugs).toContain('ongoing-story');
    expect(module.eligibleCaseStudies.map(({ id }) => id)).not.toContain('ongoing-story');
    expect(module.collectionCaseStudies.map(({ id }) => id)).not.toContain('ongoing-story');
    expect(module.featuredCaseStudies.map(({ id }) => id)).not.toContain('ongoing-story');
    expect(module.otherWorkCaseStudies).toEqual([]);
    expect(rendered.match(/ongoing-story/g)).toHaveLength(2);
    expect(rendered).toMatch(/export const ongoingCaseStudies = \[\d+\]\.map\(\(index\) => caseStudies\[index\]\);/);
  });

  it('exports ongoing stories in ASCII slug order and leaves unlabeled stories routable', async () => {
    const publication = [
      { id: 'zeta', slug: 'zeta', projectStatus: 'ongoing', completedAt: '1999-01' },
      { id: 'done', slug: 'done', projectStatus: 'completed', completedAt: '2026-08' },
      { id: 'plain', slug: 'plain' },
      { id: 'alpha', slug: 'alpha', projectStatus: 'ongoing' },
    ];
    const originalOrder = publication.map((story) => story.slug);
    const rendered = renderPublicCaseStudyModule(publication);
    const module = await import(`data:text/javascript;base64,${Buffer.from(rendered).toString('base64')}`);

    expect(publication.map((story) => story.slug)).toEqual(originalOrder);
    expect(module.ongoingCaseStudies.map(({ slug }) => slug)).toEqual(['alpha', 'zeta']);
    expect(module.ongoingCaseStudies.map(({ slug }) => slug)).toEqual(
      selectOngoingCaseStudies(publication).map(({ slug }) => slug),
    );
    expect(module.eligibleCaseStudies.map(({ slug }) => slug)).toEqual(['done']);
    expect(module.collectionCaseStudies.map(({ slug }) => slug)).toEqual(['done']);
    expect(module.caseStudySlugs).toEqual(['zeta', 'done', 'plain', 'alpha']);
    expect(module.getCaseStudyBySlug('plain')).toMatchObject({ slug: 'plain' });
    expect(module.getCaseStudyBySlug('plain')).not.toHaveProperty('projectStatus');
  });

  it('drops a completed fixture slug from the collection when it is marked other-work', async () => {
    const rendered = renderPublicCaseStudyModule([
      { id: 'fixture-one', slug: 'fixture-one', projectStatus: 'completed', completedAt: '2026-08' },
      { id: 'fixture-two', slug: 'fixture-two', projectStatus: 'completed', completedAt: '2024-01' },
    ], ['fixture-one', 'fixture-two'], ['fixture-two']);
    const module = await import(`data:text/javascript;base64,${Buffer.from(rendered).toString('base64')}`);
    expect(module.collectionCaseStudies.map(({ slug }) => slug)).toEqual(['fixture-one']);
    expect(module.otherWorkCaseStudies.map(({ slug }) => slug)).toEqual(['fixture-two']);
    expect(module.eligibleCaseStudies).toHaveLength(2);
    expect(module.eligibleCaseStudyCount).toBe(2);
  });

  it('breaks equal-month ties by ASCII slug order, independent of runtime locale', () => {
    const localeCompare = vi.spyOn(String.prototype, 'localeCompare');
    try {
      const sorted = sortCaseStudiesByCompletion([
        { slug: 'hat-bot', completedAt: '2026-08' },
        { slug: 'chat-bot', completedAt: '2026-08' },
        { slug: 'alpha', completedAt: '2026-08' },
        { slug: 'Bravo', completedAt: '2026-08' },
      ]);
      expect(sorted.map(({ slug }) => slug)).toEqual(['Bravo', 'alpha', 'chat-bot', 'hat-bot']);
      expect(localeCompare).not.toHaveBeenCalled();
    } finally {
      localeCompare.mockRestore();
    }
  });

  it('accepts approved legacy completion without inventing a month', () => {
    const manifest = manifestCopy();
    const record = manifest.records[0];
    delete record.content.completedAt;
    record.approval = explicitApproval(digest({ id: record.id, slug: record.slug, content: record.content }));
    expect(compileFixture(manifest)[0]).not.toHaveProperty('completedAt');

    const ongoing = manifestCopy();
    delete ongoing.records[0].content.completedAt;
    ongoing.records[0].content.projectStatus = 'ongoing';
    ongoing.records[0].approval = explicitApproval(digest({ id: ongoing.records[0].id, slug: ongoing.records[0].slug, content: ongoing.records[0].content }));
    expect(compileFixture(ongoing)[0]).not.toHaveProperty('completedAt');
  });

  it('projects project status from approved article content', () => {
    const manifest = manifestCopy();
    const record = manifest.records[0];
    const content = {
      title: 'Article fixture',
      summary: 'Article summary',
      projectStatus: 'completed',
      completedAt: '2026-08',
      sections: [
        { key: 'problem', heading: 'The problem', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Problem.' }] }] },
        { key: 'built', heading: 'What I built', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Built.' }] }] },
        { key: 'outcome', heading: 'The outcome', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Outcome.' }] }] },
      ],
    };
    record.variant = 'article';
    record.content = content;
    record.claimRefs = { summary: 'fixture-one.summary', outcome: 'fixture-one.outcome' };
    manifest.claims['fixture-one.summary'].value = content.summary;
    manifest.claims['fixture-one.summary'].approval = explicitApproval(digest({ id: 'fixture-one.summary', type: 'content', recordId: 'fixture-one', placement: 'summary', value: content.summary }));
    manifest.claims['fixture-one.outcome'].value = content.sections[2];
    manifest.claims['fixture-one.outcome'].approval = explicitApproval(digest({ id: 'fixture-one.outcome', type: 'content', recordId: 'fixture-one', placement: 'outcome', value: content.sections[2] }));
    record.approval = explicitApproval(digest({ id: record.id, slug: record.slug, content }));
    expect(compileFixture(manifest)[0]).toMatchObject({ projectStatus: 'completed', completedAt: '2026-08' });
  });

  it('keeps published articles available while eligible collection data requires completed status', () => {
    expect(compileFixture(manifestCopy())).toHaveLength(2);

    const ongoing = manifestCopy();
    ongoing.records[0].content.projectStatus = 'ongoing';
    delete ongoing.records[0].content.completedAt;
    ongoing.records[0].approval = explicitApproval(digest({ id: ongoing.records[0].id, slug: ongoing.records[0].slug, content: ongoing.records[0].content }));
    const compiledOngoing = compileFixture(ongoing);
    expect(compiledOngoing).toHaveLength(2);
    expect(compiledOngoing[0].projectStatus).toBe('ongoing');

    const dateWithoutStatus = manifestCopy();
    delete dateWithoutStatus.records[0].content.projectStatus;
    dateWithoutStatus.records[0].approval = explicitApproval(digest({ id: dateWithoutStatus.records[0].id, slug: dateWithoutStatus.records[0].slug, content: dateWithoutStatus.records[0].content }));
    expect(() => compileFixture(dateWithoutStatus)).toThrow(/completedAt.*requires.*project status.*completed/i);

    const ongoingWithDate = manifestCopy();
    ongoingWithDate.records[0].content.projectStatus = 'ongoing';
    ongoingWithDate.records[0].approval = explicitApproval(digest({ id: ongoingWithDate.records[0].id, slug: ongoingWithDate.records[0].slug, content: ongoingWithDate.records[0].content }));
    expect(() => compileFixture(ongoingWithDate)).toThrow(/completedAt.*requires.*project status.*completed/i);

    const missingPair = manifestCopy();
    delete missingPair.records[0].content.projectStatus;
    delete missingPair.records[0].content.completedAt;
    missingPair.records[0].approval = explicitApproval(digest({ id: missingPair.records[0].id, slug: missingPair.records[0].slug, content: missingPair.records[0].content }));
    expect(compileFixture(missingPair)[0]).not.toHaveProperty('completedAt');

    const missingCompletedAt = manifestCopy();
    delete missingCompletedAt.records[0].content.completedAt;
    missingCompletedAt.records[0].approval = explicitApproval(digest({ id: missingCompletedAt.records[0].id, slug: missingCompletedAt.records[0].slug, content: missingCompletedAt.records[0].content }));
    expect(compileFixture(missingCompletedAt)[0]).not.toHaveProperty('completedAt');

    const invalid = manifestCopy();
    invalid.records[0].content.projectStatus = 'unknown';
    invalid.records[0].approval = explicitApproval(digest({ id: invalid.records[0].id, slug: invalid.records[0].slug, content: invalid.records[0].content }));
    expect(() => compileFixture(invalid)).toThrow(/project status.*completed.*ongoing/i);

    const invalidMonth = manifestCopy();
    invalidMonth.records[0].content.completedAt = '2026-13';
    expect(() => compileFixture(invalidMonth)).toThrow(/completedAt.*valid YYYY-MM/i);

    const changedDate = manifestCopy();
    changedDate.records[0].content.completedAt = '2026-09';
    expect(() => compileFixture(changedDate)).toThrow(/requires explicit approval/i);
  });

  it('keeps the completion month absent for approved legacy content', () => {
    const missing = manifestCopy();
    delete missing.records[0].content.completedAt;
    missing.records[0].approval = explicitApproval(digest({
      id: missing.records[0].id,
      slug: missing.records[0].slug,
      content: missing.records[0].content,
    }));
    expect(compileFixture(missing)[0]).not.toHaveProperty('completedAt');
  });

  it('still compiles the default fixture with completed status and 2026-08', () => {
    expect(compileFixture(manifestCopy())[0]).toMatchObject({ projectStatus: 'completed', completedAt: '2026-08' });
  });

  it('still compiles when both projectStatus and completedAt are omitted', () => {
    const omitted = manifestCopy();
    delete omitted.records[0].content.projectStatus;
    delete omitted.records[0].content.completedAt;
    omitted.records[0].approval = explicitApproval(digest({
      id: omitted.records[0].id,
      slug: omitted.records[0].slug,
      content: omitted.records[0].content,
    }));
    const compiled = compileFixture(omitted)[0];
    expect(compiled).not.toHaveProperty('projectStatus');
    expect(compiled).not.toHaveProperty('completedAt');
  });

  it('rejects ongoing status with a valid completion month', () => {
    const ongoing = manifestCopy();
    ongoing.records[0].content.projectStatus = 'ongoing';
    ongoing.records[0].approval = explicitApproval(digest({
      id: ongoing.records[0].id,
      slug: ongoing.records[0].slug,
      content: ongoing.records[0].content,
    }));
    expect(() => compileFixture(ongoing)).toThrow(/completedAt.*requires.*project status.*completed/i);
  });

  it('retains dated and undated completed legacy records together', () => {
    const mixed = manifestCopy();
    delete mixed.records[1].content.completedAt;
    mixed.records[1].approval = explicitApproval(digest({
      id: mixed.records[1].id,
      slug: mixed.records[1].slug,
      content: mixed.records[1].content,
    }));
    expect(compileFixture(mixed)[1]).not.toHaveProperty('completedAt');
  });

  it('rejects draft payloads, changed baseline identity, and moved approved claims', () => {
    const draft = manifestCopy();
    draft.records.push({ id: 'private-sentinel', slug: 'private-sentinel', status: 'draft', content: { secret: 'DO_NOT_PUBLISH' } });
    expect(() => compileFixture(draft)).toThrow(/unsupported fields/i);

    const renamed = manifestCopy();
    renamed.records[0].slug = 'new-public-route';
    expect(() => compileFixture(renamed)).toThrow(/matching hash/i);

    const moved = manifestCopy();
    moved.claims['fixture-one.summary'].placement = 'outcome';
    expect(() => compileFixture(moved)).toThrow(/exact value/i);
  });

  it('fails closed for duplicate slugs, missing approvals, and unsafe external links', () => {
    const duplicate = manifestCopy();
    duplicate.records[1].slug = duplicate.records[0].slug;
    expect(() => compileFixture(duplicate)).toThrow(/duplicate id or slug/i);

    const missingApproval = manifestCopy();
    delete missingApproval.records[0].approval;
    expect(() => compileFixture(missingApproval)).toThrow(/requires an approval/i);

    const invalidEvidence = manifestCopy();
    invalidEvidence.records[0].approval.evidence = 'https://:';
    expect(() => compileFixture(invalidEvidence)).toThrow(/requires explicit approval/i);

    const invalidApprovalDate = manifestCopy();
    invalidApprovalDate.records[0].approval.approvedAt = '2026-02-30T00:00:00Z';
    expect(() => compileFixture(invalidApprovalDate)).toThrow(/requires explicit approval/i);

    const unsafeLink = manifestCopy();
    unsafeLink.claims['fixture-one.external'].value = 'https://user@example.invalid/\\path';
    unsafeLink.claims['fixture-one.external'].approval = explicitApproval(digest({ id: 'fixture-one.external', type: 'external-link', recordId: 'fixture-one', placement: 'externalLinks.0', value: unsafeLink.claims['fixture-one.external'].value }));
    expect(() => compileFixture(unsafeLink)).toThrow(/unsafe URL/i);

    const missingClaimApproval = manifestCopy();
    delete missingClaimApproval.claims['fixture-one.external'].approval;
    expect(() => compileFixture(missingClaimApproval)).toThrow(/claim .* requires an approval/i);

    const unsafeAssetPath = manifestCopy();
    unsafeAssetPath.records[0].content.image.src = '/assets/case-studies/../escape.webp';
    unsafeAssetPath.records[0].approval = explicitApproval(digest({ id: unsafeAssetPath.records[0].id, slug: unsafeAssetPath.records[0].slug, content: unsafeAssetPath.records[0].content }));
    expect(() => compileFixture(unsafeAssetPath)).toThrow(/unsafe case-study asset path/i);

    const invalidIdentity = manifestCopy();
    invalidIdentity.records[0].id = '';
    expect(() => compileFixture(invalidIdentity)).toThrow(/safe id and slug/i);

    const invalidLabel = manifestCopy();
    invalidLabel.records[0].content.externalLinks[0].label = { unsupported: true };
    invalidLabel.records[0].approval = explicitApproval(digest({ id: invalidLabel.records[0].id, slug: invalidLabel.records[0].slug, content: invalidLabel.records[0].content }));
    expect(() => compileFixture(invalidLabel)).toThrow(/label must be a non-empty string/i);
  });

  it('rejects new-article image paths with unsupported or mismatched extensions', () => {
    const articleManifest = (publicPath) => {
      const manifest = manifestCopy();
      const root = unitRoots.get(manifest);
      const id = `article-${publicPath.slice(publicPath.lastIndexOf('/') + 1).split('.')[1] ?? 'fixture'}`;
      const content = {
        title: 'Article fixture', summary: 'Article summary.',
        image: { src: publicPath, alt: 'Article fixture image.', width: 1, height: 1 },
        sections: [
          { key: 'problem', heading: 'The problem', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Problem.' }] }] },
          { key: 'built', heading: 'What I built', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Built.' }] }] },
          { key: 'outcome', heading: 'The outcome', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: 'Outcome.' }] }] },
        ],
      };
      const summaryRef = `${id}.summary`;
      const outcomeRef = `${id}.outcome`;
      const claimApproval = (claimId, placement, value) => ({
        type: 'content', recordId: id, placement, value,
        approval: explicitApproval(digest({ id: claimId, type: 'content', recordId: id, placement, value })),
      });
      manifest.claims[summaryRef] = claimApproval(summaryRef, 'summary', content.summary);
      manifest.claims[outcomeRef] = claimApproval(outcomeRef, 'outcome', content.sections[2]);
      manifest.records.push({
        id, slug: id, status: 'published', variant: 'article', content,
        approval: explicitApproval(digest({ id, slug: id, content })),
        claimRefs: { summary: summaryRef, outcome: outcomeRef },
      });
      const file = `public${publicPath}`;
      writeFileSync(path.join(root, file), validFixturePng);
      manifest.assets[publicPath] = { file, width: 1, height: 1, format: 'png', approval: explicitApproval(digest(validFixturePng)) };
      return manifest;
    };

    expect(() => compileFixture(articleManifest('/assets/case-studies/format-probe.html'))).toThrow(/safe public case-study image path.*\.png.*\.jpg.*\.jpeg.*\.webp/i);
    expect(() => compileFixture(articleManifest('/assets/case-studies/format-probe.jpg'))).toThrow(/extension.*does not match its actual png format/i);
  });

  it('renders a deny-all deployment rule when every case study is withdrawn', () => {
    const rendered = deploymentHtaccess(readFileSync('public/.htaccess', 'utf8'), []);
    expect(rendered).toContain('RewriteRule ^project/ - [R=404,L]');
  });

  it.concurrent('builds from a self-contained fixture, excludes drafts, and withdraws stale public output', async ({ onTestFinished }) => {
    const directory = buildFixture(onTestFinished);
    const manifestPath = path.join(directory, 'publication/case-study-manifest.js');
    const trackedHtaccess = readFileSync(path.join(directory, 'public/.htaccess'));
    const trackedSitemap = readFileSync(path.join(directory, 'public/sitemap.xml'));
    writeFileSync(path.join(directory, 'public/assets/case-studies/private-sentinel.webp'), 'PRIVATE_SENTINEL_ASSET');
    writeFileSync(manifestPath, `${readFileSync(manifestPath, 'utf8')}\n${fixtureManifestSetup}\ncaseStudyPublicationManifest.records.push({ id: 'private-sentinel', slug: 'private-sentinel', status: 'draft' });\n`);
    await runPublicationBuild(directory);
    await runAffectedTests(directory);
    const dist = path.join(directory, 'dist');
    const initialFiles = outputFiles(dist);
    const initialEntry = initialFiles.find((file) => /\/assets\/index-.*\.js$/.test(file));
    expect(Buffer.concat(initialFiles.map((file) => readFileSync(file))).includes(Buffer.from('private-sentinel'))).toBe(false);
    expect(existsSync(path.join(dist, 'assets/case-studies/private-sentinel.webp'))).toBe(false);
    expect(existsSync(path.join(dist, 'assets/case-studies/fixture-approved.webp'))).toBe(true);
    expect(existsSync(path.join(dist, 'assets/case-studies/obsolete-approved.webp'))).toBe(false);
    expect(existsSync(path.join(dist, 'project/fixture-case-study/index.html'))).toBe(true);
    for (const storyId of ['text-story-one', 'text-story-two']) {
      const articleHtml = readFileSync(path.join(dist, `project/${storyId}/index.html`), 'utf8');
      expect(articleHtml).toContain(`<h1>${storyId} title</h1>`);
      expect(articleHtml).toContain(`${storyId} outcome`);
      expect(articleHtml).toContain('href="/case-studies/"');
      expect(articleHtml).toContain('href="/contact/"');
    }

    writeFileSync(manifestPath, `${readFileSync(manifestPath, 'utf8')}\ncaseStudyPublicationManifest.records.splice(0, caseStudyPublicationManifest.records.length, { id: 'fixture-case-study', slug: 'fixture-case-study', status: 'draft' }, { id: 'private-sentinel', slug: 'private-sentinel', status: 'draft' });\n`);
    rmSync(path.join(directory, 'public/assets/case-studies/obsolete-approved.webp'));
    await runPublicationBuild(directory);
    await runAffectedTests(directory);
    const withdrawnFiles = outputFiles(dist);
    const outputText = Buffer.concat(withdrawnFiles.map((file) => readFileSync(file))).toString('latin1');
    expect(outputText).not.toContain('fixture-case-study');
    expect(outputText).not.toContain('Rechnungsdaten mit n8n extrahieren');
    expect(existsSync(path.join(dist, 'project/fixture-case-study'))).toBe(false);
    expect(existsSync(path.join(dist, 'assets/case-studies/fixture-approved.webp'))).toBe(false);
    expect(existsSync(initialEntry)).toBe(false);
    expect(readFileSync(path.join(directory, 'public/.htaccess'))).toEqual(trackedHtaccess);
    expect(readFileSync(path.join(directory, 'public/sitemap.xml'))).toEqual(trackedSitemap);

    expect(readFileSync(path.join(dist, '.htaccess'), 'utf8')).toContain('RewriteRule ^project/ - [R=404,L]');
    expect(readFileSync(path.join(dist, 'sitemap.xml'), 'utf8')).not.toContain('/project/');
    expect(existsSync(path.join(dist, 'project'))).toBe(false);
  }, 180_000);

  it.concurrent('prepares, stages, and builds two text stories with safe literal-dollar SEO and revisions', async ({ onTestFinished }) => {
    const directory = buildFixture(onTestFinished, { publicationOnly: true });
    cpSync('public/assets/case-studies', path.join(directory, 'public/assets/case-studies'), { recursive: true, force: true });
    const sourceOne = path.join(directory, 'story-one.md');
    const sourceTwo = path.join(directory, 'story-two.md');
    mkdirSync(path.join(directory, 'assets/text-story-one'), { recursive: true });
    writeFileSync(path.join(directory, 'assets/text-story-one/cover.png'), validFixturePng);
    writeFileSync(path.join(directory, 'assets/text-story-one/cover-revised.webp'), validFixtureWebp);
    const writeStory = (filePath, id, title, summary, outcome, image) => writeFileSync(filePath, `---\nid: ${id}\ntitle: "${title}"\nsummary: "${summary}"\n${image ? `image:\n  src: ${image}\n  alt: ${id} reviewed cover\n` : ''}---\n\n## The problem\n\nThe ${id} problem uses **bold** language.\n\n- First item\n- Second item\n\n## What I built\n\nI built a small workflow for the ${id} story.\n\n1. Prepare the input.\n2. Review the output.\n\n## The outcome\n\n${outcome}\n\n## Private notes\n\nPRIVATE_CASE_STUDY_SENTINEL and DRAFT_CASE_STUDY_SENTINEL\n`);
    writeStory(sourceOne, 'text-story-one', 'Text story $& one', "A summary with $' replacement markers.", "Outcome with $& and $' markers.", 'cover.png');
    writeStory(sourceTwo, 'text-story-two', 'Text story two', 'Second story summary.', 'Second story outcome.');

    await runCaseStudyPrepare(directory, [sourceOne, sourceTwo]);
    const candidatePath = path.join(directory, '.case-study-preview/candidate.json');
    await runCaseStudyStage(directory, candidatePath);
    const stagedAfterInitial = JSON.parse(readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8').match(/= ([\s\S]*);\s*$/)[1]);
    const secondRecordBeforeRevision = structuredClone(stagedAfterInitial.records.find((record) => record.id === 'text-story-two'));
    await runPublicationBuild(directory);
    const assertNoSentinels = () => {
      const output = Buffer.concat(outputFiles(path.join(directory, 'dist')).map((file) => readFileSync(file))).toString('utf8');
      expect(output).not.toContain('PRIVATE_CASE_STUDY_SENTINEL');
      expect(output).not.toContain('DRAFT_CASE_STUDY_SENTINEL');
    };
    assertNoSentinels();
    expect(outputFiles(path.join(directory, 'dist')).some((file) => /assets\/case-studies\/text-story-one-.*\.png$/.test(file))).toBe(true);
    const firstHtml = readFileSync(path.join(directory, 'dist/project/text-story-one/index.html'), 'utf8');
    expect(firstHtml).toContain('<h1>Text story $&amp; one</h1>');
    expect(firstHtml).toContain('content="Text story $&amp; one | Vivek Patel"');
    expect(firstHtml).toContain("content=\"A summary with $' replacement markers.\"");
    expect(firstHtml).toContain('Outcome with $&amp; and $&#x27; markers.');
    expect(firstHtml).toContain('<ul>');
    expect(firstHtml).toContain('<ol>');
    expect(firstHtml).not.toContain('private');
    const secondBeforeRevision = readFileSync(path.join(directory, 'dist/project/text-story-two/index.html'), 'utf8');

    const staleDigest = digest(readFileSync(path.join(directory, '.case-study-preview/candidate.json')));
    const stagedBeforeInvalidRevision = readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8');
    const candidateBeforeFailedBatch = readFileSync(path.join(directory, '.case-study-preview/candidate.json'), 'utf8');
    writeFileSync(sourceTwo, '---\nid: text-story-two\ntitle: Broken story\nsummary: Broken summary\n---\n\n## Missing heading\n\nThis batch is intentionally invalid.\n');
    await expect(runCaseStudyPrepare(directory, [sourceOne, sourceTwo])).rejects.toThrow(/The problem|image|heading|required/i);
    expect(readFileSync(path.join(directory, '.case-study-preview/candidate.json'), 'utf8')).toBe(candidateBeforeFailedBatch);
    writeStory(sourceTwo, 'text-story-two', 'Text story two', 'Second story summary.', 'Second story outcome.');
    writeStory(sourceOne, 'text-story-one', 'Text story $& one revised', "A revised summary with $' markers.", "A revised outcome with $& and $' markers.", 'cover-revised.webp');
    await runCaseStudyPrepare(directory, [sourceOne]);
    await expect(runCaseStudyStageWithDigest(directory, candidatePath, staleDigest)).rejects.toThrow(/digest mismatch/i);
    expect(readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8')).toBe(stagedBeforeInvalidRevision);
    await runCaseStudyStage(directory, candidatePath);
    await runPublicationBuild(directory);
    const revisedHtml = readFileSync(path.join(directory, 'dist/project/text-story-one/index.html'), 'utf8');
    expect(revisedHtml).toContain('<h1>Text story $&amp; one revised</h1>');
    expect(revisedHtml).toContain('A revised summary with $\' markers.');
    expect(revisedHtml).toContain('A revised outcome with $&amp; and $&#x27; markers.');
    expect(revisedHtml).toContain('<meta data-react-helmet="true" property="og:title" content="Text story $&amp; one revised | Vivek Patel" />');
    expect(revisedHtml).toContain('<meta data-react-helmet="true" property="og:description" content="A revised summary with $\' markers." />');
    const revisedOgImage = revisedHtml.match(/<meta[^>]+property="og:image"[^>]+>/i)?.[0] ?? '';
    expect(revisedOgImage).toContain('https://www.vivekapatel.com/assets/case-studies/text-story-one-');
    expect(revisedOgImage).toMatch(/\.webp"/);
    expect(outputFiles(path.join(directory, 'dist')).some((file) => /assets\/case-studies\/text-story-one-.*\.webp$/.test(file))).toBe(true);
    expect(outputFiles(path.join(directory, 'dist')).some((file) => /assets\/case-studies\/text-story-one-.*\.png$/.test(file))).toBe(false);
    assertNoSentinels();
    expect(revisedHtml).not.toContain('A summary with $\' replacement markers.');
    const stagedAfterRevision = JSON.parse(readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8').match(/= ([\s\S]*);\s*$/)[1]);
    expect(stagedAfterRevision.records.find((record) => record.id === 'text-story-two')).toEqual(secondRecordBeforeRevision);
    await runAffectedTests(directory);
    const secondAfterRevision = readFileSync(path.join(directory, 'dist/project/text-story-two/index.html'), 'utf8');
    expect(secondAfterRevision).toContain('<h1>Text story two</h1>');
    expect(secondAfterRevision).toContain('Second story outcome.');
    expect(secondAfterRevision.replace(/index-[A-Za-z0-9_-]+\.js/g, 'index-HASH.js')).toBe(
      secondBeforeRevision.replace(/index-[A-Za-z0-9_-]+\.js/g, 'index-HASH.js'),
    );

    const entryBeforeWithdrawal = outputFiles(path.join(directory, 'dist')).find((file) => /\/assets\/index-[A-Za-z0-9_-]+\.js$/.test(file));
    expect(entryBeforeWithdrawal).toBeTruthy();
    const stagedBeforeWithdrawal = readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8');
    expect(await runCaseStudyWithdraw(directory, 'text-story-two')).toContain('text-story-two');
    const withdrawalOutput = readFileSync(path.join(directory, 'publication/staged-case-study-publication.js'), 'utf8');
    expect(withdrawalOutput).toContain('"id": "text-story-two"');
    expect(withdrawalOutput).toContain('"status": "draft"');
    expect(withdrawalOutput).not.toContain('Second story outcome.');
    expect(withdrawalOutput).toContain('text-story-one');
    expect(withdrawalOutput).not.toBe(stagedBeforeWithdrawal);
    await runPublicationBuild(directory);
    expect(existsSync(path.join(directory, 'dist/project/text-story-two'))).toBe(false);
    expect(existsSync(path.join(directory, 'dist/project/text-story-one/index.html'))).toBe(true);
    expect(existsSync(entryBeforeWithdrawal)).toBe(false);
    assertNoSentinels();
    expect(readFileSync(path.join(directory, 'dist/.htaccess'), 'utf8')).toContain('RewriteRule ^project/(n8n-openai-data-extraction|invoice-ocr-extraction|yolo-computer-vision-optimization|text-story-one)/?$ index.html [L]');
    expect(readFileSync(path.join(directory, 'dist/sitemap.xml'), 'utf8')).not.toContain('/project/text-story-two/');
  }, 180_000);

  it.concurrent('withdraws baseline identities through the CLI while retaining a genuinely shared public asset', async ({ onTestFinished }) => {
    const directory = buildFixture(onTestFinished, { publicationOnly: true });
    const sharedBytes = validFixtureWebp;
    const sharedPath = path.join(directory, 'public/assets/case-studies/shared-fixture.webp');
    writeFileSync(sharedPath, sharedBytes);
    const manifestPath = path.join(directory, 'publication/case-study-manifest.js');
    const sharedPublicPath = '/assets/case-studies/shared-fixture.webp';
    const sharedImage = { src: sharedPublicPath, alt: 'Shared synthetic fixture image.', width: 1, height: 1 };
    const sharedStory = (id) => ({
      id, slug: id, status: 'published', variant: 'article',
      content: {
        title: `${id} title`, summary: `${id} summary`, image: sharedImage,
        sections: [
          { key: 'problem', heading: 'The problem', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: `${id} problem` }] }] },
          { key: 'built', heading: 'What I built', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: `${id} build` }] }] },
          { key: 'outcome', heading: 'The outcome', nodes: [{ type: 'paragraph', children: [{ type: 'text', value: `${id} outcome` }] }] },
        ],
      },
      claimRefs: { summary: `${id}.summary`, outcome: `${id}.outcome` },
    });
    const sharedRecords = ['text-story-one', 'text-story-two'].map((id) => {
      const record = sharedStory(id);
      record.approval = explicitApproval(digest({ id, slug: id, content: record.content }));
      return record;
    });
    const sharedClaims = Object.fromEntries(sharedRecords.flatMap((record) => [
      [record.claimRefs.summary, { type: 'content', recordId: record.id, placement: 'summary', value: record.content.summary, approval: explicitApproval(digest({ id: record.claimRefs.summary, type: 'content', recordId: record.id, placement: 'summary', value: record.content.summary })) }],
      [record.claimRefs.outcome, { type: 'content', recordId: record.id, placement: 'outcome', value: record.content.sections[2], approval: explicitApproval(digest({ id: record.claimRefs.outcome, type: 'content', recordId: record.id, placement: 'outcome', value: record.content.sections[2] })) }],
    ]));
    const sharedBaseline = {
      schemaVersion: 1, claims: sharedClaims,
      assets: { [sharedPublicPath]: { file: 'public/assets/case-studies/shared-fixture.webp', width: 1, height: 1, format: 'webp', approval: explicitApproval(digest(sharedBytes)) } },
      records: sharedRecords,
    };
    writeFileSync(manifestPath, `import { stagedCaseStudyPublication } from './staged-case-study-publication.js';\nimport { mergeCaseStudyManifest } from './case-study-manifest-merge.js';\nexport const caseStudyPublicationBaseline = ${JSON.stringify(sharedBaseline)};\nexport const caseStudyPublicationManifest = mergeCaseStudyManifest(caseStudyPublicationBaseline, stagedCaseStudyPublication);\n`);

    await runPublicationBuild(directory);
    expect(existsSync(path.join(directory, 'dist/project/text-story-one/index.html'))).toBe(true);
    expect(existsSync(path.join(directory, 'dist/project/text-story-two/index.html'))).toBe(true);
    expect(existsSync(path.join(directory, 'dist/assets/case-studies/shared-fixture.webp'))).toBe(true);

    expect(await runCaseStudyWithdraw(directory, 'text-story-one')).toContain('text-story-one');
    await runPublicationBuild(directory);
    expect(existsSync(path.join(directory, 'dist/project/text-story-one'))).toBe(false);
    expect(existsSync(path.join(directory, 'dist/project/text-story-two/index.html'))).toBe(true);
    expect(existsSync(path.join(directory, 'dist/assets/case-studies/shared-fixture.webp'))).toBe(true);
    expect(readFileSync(path.join(directory, 'dist/.htaccess'), 'utf8')).toContain('RewriteRule ^project/(text-story-two)/?$ index.html [L]');

    expect(await runCaseStudyWithdraw(directory, 'text-story-two')).toContain('text-story-two');
    await runPublicationBuild(directory);
    expect(existsSync(path.join(directory, 'dist/project'))).toBe(false);
    expect(existsSync(path.join(directory, 'dist/assets/case-studies/shared-fixture.webp'))).toBe(false);
    expect(readFileSync(path.join(directory, 'dist/.htaccess'), 'utf8')).toContain('RewriteRule ^project/ - [R=404,L]');
    expect(readFileSync(path.join(directory, 'dist/sitemap.xml'), 'utf8')).not.toContain('/project/');
  }, 180_000);
});
