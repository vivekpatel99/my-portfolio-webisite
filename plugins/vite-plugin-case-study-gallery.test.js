// @vitest-environment node
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compileCaseStudyPublication } from '../publication/compile-case-studies.js';
import { caseStudyThumbnailRegistry } from '../publication/case-study-derivatives.js';
import { stagedCaseStudyPublication } from '../publication/staged-case-study-publication.js';
import { caseStudyImageSources } from '../tools/generate-case-study-display-images.js';
import publicationPlugin, {
  assertCaseStudyBinding,
  assertDisplayDimensions,
  assertDisplayFilenameHash,
  assertThumbnailDimensions,
  assertThumbnailFilenameHash,
} from './vite-plugin-case-study-publication.js';

const SOURCE = '/assets/case-studies/n8n-openai-data-extraction-b11f57c86cd2e19c810cc72df7925d1ac3a65c0aabfcdf29a7298f78c5b6dc82.png';
const THUMBNAIL = '/assets/case-studies/n8n-openai-data-extraction-e6fbcc7caa954b217adfa063990d460059e44d08808ad85c9e8988418920104c-thumb-bd1dc61ef269.jpg';
const DISPLAY = '/assets/case-studies/case-study-display-b11f57c86cd2-3d31a82cd9be.webp';
const SOURCE_SHA256 = 'b11f57c86cd2e19c810cc72df7925d1ac3a65c0aabfcdf29a7298f78c5b6dc82';
const DISPLAY_SHA256 = '3d31a82cd9be1728715aee6dcbad56c026e00cdc32420c2073698cba9751dc13';

const createMiddleware = () => {
  const use = vi.fn();
  publicationPlugin().configureServer({ middlewares: { use } });
  return use.mock.calls[0][0];
};

describe('gallery asset delivery', () => {
  it('emits published originals and their bounded derivatives only once', () => {
    const emitted = [];
    publicationPlugin().generateBundle.call({ emitFile: (asset) => emitted.push(asset.fileName) });
    expect(emitted).toContain(SOURCE.replace(/^\//, ''));
    expect(emitted).toContain(THUMBNAIL.replace(/^\//, ''));
    expect(emitted).toContain(DISPLAY.replace(/^\//, ''));
    const expectedDisplays = new Set(caseStudyImageSources(compileCaseStudyPublication()).map((source) => {
      const display = caseStudyThumbnailRegistry[source]?.display?.src;
      expect(display).toBeTruthy();
      return display.replace(/^\//, '');
    }));
    expect(emitted.filter((fileName) => fileName.startsWith('assets/case-studies/case-study-display-')).sort())
      .toEqual([...expectedDisplays].sort());
    expect(emitted).not.toContain('assets/case-studies/planning-graph.webp');
    expect(emitted).not.toContain('assets/case-studies/n8n-excel-to-json-thumb-7d0eae27bff6.jpg');
    expect(emitted).not.toContain('assets/case-studies/football-tracking.mp4');
    expect(new Set(emitted).size).toBe(emitted.length);
  });

  it('allows published display requests but denies unpublished registered assets', () => {
    const middleware = createMiddleware();
    const allowedResponse = { end: vi.fn() };
    const next = vi.fn();
    middleware({ url: `${DISPLAY}?cache=%` }, allowedResponse, next);
    expect(next).toHaveBeenCalledExactlyOnceWith();
    expect(allowedResponse.end).not.toHaveBeenCalled();
    expect(allowedResponse.statusCode).toBeUndefined();

    const thumbResponse = { end: vi.fn() };
    middleware({ url: '/assets/case-studies/n8n-excel-to-json-thumb-7d0eae27bff6.jpg' }, thumbResponse, () => { throw new Error('Unpublished thumbnail was allowed'); });
    expect(thumbResponse.statusCode).toBe(404);
    expect(thumbResponse.end).toHaveBeenCalledOnce();

    const displayResponse = { end: vi.fn() };
    middleware({ url: '/assets/case-studies/case-study-display-deadbeefdead-deadbeefdead.webp' }, displayResponse, () => { throw new Error('Unpublished display derivative was allowed'); });
    expect(displayResponse.statusCode).toBe(404);
    expect(displayResponse.end).toHaveBeenCalledOnce();
  });

  it.each([
    '/assets/case-studies/%E0%A4%A',
    '/assets/%252e%252e/public/assets/case-studies/football-tracking.mp4',
    '/assets/case-studies/%00.mp4',
    'http://localhost/public/assets/case-studies/football-tracking.mp4',
  ])('returns 400 for malformed or ambiguous path %s', (url) => {
    const response = { end: vi.fn() };
    const next = vi.fn();
    createMiddleware()({ url }, response, next);
    expect(response.statusCode).toBe(400);
    expect(response.end).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });

  it.each([
    '/sitemap.xml',
    '/assets/case-studies',
    '/public/assets/case-studies',
    `/public${DISPLAY}`,
    '/@fs//workspace/public/assets/case-studies',
    `/@fs//workspace/public${DISPLAY}`,
    '/@fs/C:\\workspace\\public\\assets\\case-studies',
    `/@fs/C:\\workspace\\public${DISPLAY.replaceAll('/', '\\')}`,
    `/assets/%2e%2e/public${DISPLAY}`,
  ])('returns 404 for blocked path %s', (url) => {
    const response = { end: vi.fn() };
    const next = vi.fn();
    createMiddleware()({ url }, response, next);
    expect(response.statusCode).toBe(404);
    expect(response.end).toHaveBeenCalledOnce();
    expect(next).not.toHaveBeenCalled();
  });

  it('invalidates the public module only for files inside publication/', () => {
    const module = {};
    const moduleGraph = { getModuleById: vi.fn(() => module), invalidateModule: vi.fn() };
    const plugin = publicationPlugin();
    expect(plugin.handleHotUpdate({ file: 'publication-notes/review.js', server: { moduleGraph } })).toBeUndefined();
    expect(moduleGraph.getModuleById).not.toHaveBeenCalled();
    expect(plugin.handleHotUpdate({ file: 'publication/case-study-manifest.js', server: { moduleGraph } })).toEqual([module]);
    expect(moduleGraph.invalidateModule).toHaveBeenCalledExactlyOnceWith(module);
  });

  it('binds every registered derivative to committed files and requires displays for published images', () => {
    // Use publication membership, not entry.display, so a missing required display cannot excuse itself.
    const publishedRasterPaths = new Set(Object.keys(stagedCaseStudyPublication.assets)
      .filter((sourcePath) => /\.(?:avif|jpe?g|png|webp)$/i.test(sourcePath)));
    expect(publishedRasterPaths.size).toBeGreaterThan(0);
    for (const sourcePath of Object.keys(caseStudyThumbnailRegistry)) {
      expect(() => assertCaseStudyBinding('public', sourcePath, { requireDisplay: publishedRasterPaths.has(sourcePath) }), sourcePath).not.toThrow();
    }
  });

  it('rejects tampered source, thumbnail and display bytes', () => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'case-study-display-binding-'));
    const publicDirectory = path.join(directory, 'public');
    const copy = (publicPath) => {
      const target = path.join(publicDirectory, publicPath.replace(/^\//, ''));
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(`public${publicPath}`, target);
      return target;
    };
    const sourceFile = copy(SOURCE);
    const thumbnailFile = copy(THUMBNAIL);
    const displayFile = copy(DISPLAY);
    try {
      expect(() => assertCaseStudyBinding(publicDirectory, SOURCE, { requireDisplay: true })).not.toThrow();
      writeFileSync(sourceFile, 'tampered source');
      expect(() => assertCaseStudyBinding(publicDirectory, SOURCE, { requireDisplay: true })).toThrow(/source changed/i);

      cpSync(`public${SOURCE}`, sourceFile);
      writeFileSync(thumbnailFile, 'tampered thumbnail');
      expect(() => assertCaseStudyBinding(publicDirectory, SOURCE, { requireDisplay: true })).toThrow(/thumbnail changed/i);

      cpSync(`public${THUMBNAIL}`, thumbnailFile);
      writeFileSync(displayFile, 'tampered display');
      expect(() => assertCaseStudyBinding(publicDirectory, SOURCE, { requireDisplay: true })).toThrow(/display derivative changed/i);

      writeFileSync(displayFile, Buffer.alloc(100_001));
      expect(() => assertCaseStudyBinding(publicDirectory, SOURCE, { requireDisplay: true })).toThrow(/exceeds 100000 bytes/i);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it('rejects display format, registered dimensions and stale filename hashes', () => {
    expect(() => assertDisplayDimensions({ type: 'png', width: 2049, height: 600 }, DISPLAY, { width: 2049, height: 600 })).toThrow(/WebP/i);
    expect(() => assertDisplayDimensions({ type: 'webp', width: 2048, height: 600 }, DISPLAY, { width: 2049, height: 600 })).toThrow(/dimensions/i);
    expect(() => assertDisplayDimensions({ type: 'webp', width: 2049, height: 600 }, DISPLAY, { width: 2049, height: 600 })).not.toThrow();
    expect(() => assertDisplayFilenameHash('/assets/case-studies/case-study-display-deadbeefdead-3d31a82cd9be.webp', SOURCE_SHA256, DISPLAY_SHA256)).toThrow(/source and derivative hashes/i);
    expect(() => assertDisplayFilenameHash('/assets/case-studies/case-study-display-b11f57c86cd2-deadbeefdead.webp', SOURCE_SHA256, DISPLAY_SHA256)).toThrow(/source and derivative hashes/i);
    expect(() => assertDisplayFilenameHash(DISPLAY, SOURCE_SHA256, DISPLAY_SHA256)).not.toThrow();
  });

  it('keeps the bounded JPEG thumbnail contract', () => {
    expect(() => assertThumbnailDimensions({ type: 'png', width: 320, height: 200 }, '/thumb.png')).toThrow(/JPEG/i);
    expect(() => assertThumbnailDimensions({ type: 'jpg', width: 321, height: 200 }, '/thumb.jpg')).toThrow(/320px/i);
    expect(() => assertThumbnailDimensions({ type: 'jpg', width: 200, height: 321 }, '/thumb.jpg')).toThrow(/320px/i);
    expect(() => assertThumbnailDimensions({ type: 'jpg', width: 320, height: 200 }, '/thumb.jpg')).not.toThrow();
    expect(() => assertThumbnailFilenameHash('/assets/case-studies/example-thumb-deadbeefdead.jpg', '0123456789abcdef')).toThrow(/derivative hash/i);
    expect(() => assertThumbnailFilenameHash('/assets/case-studies/example-thumb-0123456789ab.jpg', '0123456789abcdef')).not.toThrow();
  });
});
