// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { compileCaseStudyPublication } from '../../publication/compile-case-studies.js';
import { caseStudyPublicationBaseline } from '../../publication/case-study-manifest.js';
import Gallery, { collectGalleryImages, galleryStageAspectRatio } from './CaseStudyGallery.js';
import { caseStudyDisplaySrc, galleryThumbnailSrc } from '../lib/caseStudyThumbnails.js';
import CaseStudyArticle from './CaseStudyArticle.js';
afterEach(cleanup);
const images = ['Input', 'Output', 'Workflow'].map((alt, i) => ({ src: `/image-${i}.png`, alt, width: 800, height: 600 }));
describe('case study gallery', () => {
  it('updates overview and evidence labels when selecting media inline and in the lightbox', () => {
    const { container } = render(<Gallery images={images} overviewSrc={images[0].src} />);
    const inlineLabel = () => container.querySelector('.case-gallery-stage .detection-label').textContent;
    expect(inlineLabel()).toBe('PROJECT OVERVIEW');
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Output' }));
    expect(inlineLabel()).toBe('PROJECT EVIDENCE');
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Output' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog.querySelector('.detection-label').textContent).toBe('PROJECT EVIDENCE');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Show image 1: Input' }));
    expect(dialog.querySelector('.detection-label').textContent).toBe('PROJECT OVERVIEW');
    expect(inlineLabel()).toBe('PROJECT OVERVIEW');
    expect(dialog.querySelector('.case-gallery-stage .detection-label')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next image' }));
    expect(dialog.querySelector('.detection-label').textContent).toBe('PROJECT EVIDENCE');
    expect(inlineLabel()).toBe('PROJECT EVIDENCE');
  });
  it('labels a single overview cover without adding gallery controls', () => {
    const { container } = render(<Gallery images={[images[0]]} overviewSrc={images[0].src} />);
    expect(container.querySelector('.case-study-cover-stage .detection-label').textContent).toBe('PROJECT OVERVIEW');
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link').getAttribute('href')).toBe(images[0].src);
  });
  it('keeps generic galleries and unmatched overview sources labeled as evidence', () => {
    const { container, rerender } = render(<Gallery images={images} />);
    expect(container.querySelector('.detection-label').textContent).toBe('PROJECT EVIDENCE');
    rerender(<Gallery images={[images[0]]} overviewSrc="/another-overview.png" />);
    expect(container.querySelector('.detection-label').textContent).toBe('PROJECT EVIDENCE');
  });
  it('labels the static overview while preserving media links and no-JS captions', () => {
    const captioned = images.map((image, i) => ({ ...image, caption: `Caption ${i + 1}` }));
    const html = renderToStaticMarkup(<Gallery images={captioned} overviewSrc={images[0].src} interactive={false} />);
    expect(html).toContain('PROJECT OVERVIEW');
    expect(html).not.toContain('PROJECT EVIDENCE');
    captioned.forEach((image) => {
      expect(html).toContain(`href="${image.src}"`);
      expect(html).toContain(image.caption);
    });
    expect(html).toContain('<noscript>');
    expect(html).not.toContain('<button');
  });
  it('renders every compiled public article cover as an overview', () => {
    const stories = compileCaseStudyPublication();
    expect(stories.length).toBeGreaterThan(0);
    for (const story of stories) {
      const html = renderToStaticMarkup(<CaseStudyArticle story={story} />);
      expect(html, story.slug).toContain('PROJECT OVERVIEW');
      expect(html, story.slug).not.toContain('PROJECT EVIDENCE');
      expect(html, story.slug).toContain(`src="${caseStudyDisplaySrc(story.image)}"`);
    }
  });
  it('collects approved legacy gallery images from the public record', () => {
    const story = compileCaseStudyPublication({ manifest: caseStudyPublicationBaseline }).find(({ slug }) => slug === 'invoice-ocr-extraction');
    expect(story.gallery).toHaveLength(2);
    expect(collectGalleryImages(story).map(({ src }) => src)).toEqual([
      '/assets/case-studies/invoice-ocr.webp',
      '/assets/case-studies/invoice-ocr-excel-results.png',
    ]);
  });
  it('collects only story images in order and deduplicates by source', () => {
    expect(collectGalleryImages({ image: images[0], sections: [{ nodes: [{ children: [{ type: 'image', ...images[0] }, { type: 'image', ...images[1] }] }] }] })).toEqual(images.slice(0, 2));
  });
  it('merges missing metadata from a later duplicate source', () => {
    const first = { ...images[0], alt: undefined };
    const duplicate = { type: 'image', ...images[0], alt: 'Later alt', caption: 'Later caption' };
    expect(collectGalleryImages({ image: first, sections: [{ nodes: [duplicate] }] })[0]).toMatchObject({
      src: images[0].src, alt: 'Later alt', caption: 'Later caption',
    });
  });
  it('keeps the first caption when duplicate sources both have captions', () => {
    const first = { ...images[0], caption: 'First caption' };
    const duplicate = { type: 'image', ...images[0], caption: 'Later caption' };
    expect(collectGalleryImages({ image: first, sections: [{ nodes: [duplicate] }] })[0].caption).toBe('First caption');
  });
  it('merges missing width and height from later duplicate sources without overwriting existing dimensions', () => {
    const first = { src: images[0].src, alt: images[0].alt };
    const duplicate = { type: 'image', src: images[0].src, alt: images[0].alt, width: 1280, height: 720 };
    expect(collectGalleryImages({ image: first, sections: [{ nodes: [duplicate] }] })[0]).toMatchObject({
      src: images[0].src,
      width: 1280,
      height: 720,
    });

    const partial = { src: images[1].src, alt: images[1].alt, width: 800 };
    const later = { type: 'image', src: images[1].src, alt: images[1].alt, width: 1600, height: 900 };
    expect(collectGalleryImages({ image: partial, sections: [{ nodes: [later] }] })[0]).toMatchObject({
      src: images[1].src,
      width: 800,
      height: 900,
    });
  });
  it('sizes the inline stage to wide canvases and keeps 4:3 for taller media', () => {
    expect(galleryStageAspectRatio({ width: 2984, height: 874 })).toBe('2984 / 874');
    expect(galleryStageAspectRatio({ width: 2448, height: 684 })).toBe('2448 / 684');
    expect(galleryStageAspectRatio({ width: 2140, height: 458 })).toBe('2140 / 458');
    expect(galleryStageAspectRatio({ width: 960, height: 720 })).toBe('4 / 3');
    expect(galleryStageAspectRatio({ width: 1654, height: 2339 })).toBe('4 / 3');
    expect(galleryStageAspectRatio({ width: 1068, height: 436 })).toBe('1068 / 436');
    expect(galleryStageAspectRatio({})).toBe('4 / 3');
    expect(galleryStageAspectRatio()).toBe('4 / 3');
    expect(galleryStageAspectRatio({ width: 0, height: 100 })).toBe('4 / 3');
    expect(galleryStageAspectRatio({ width: '2984', height: '874' })).toBe('2984 / 874');
  });
  it('applies the selected image ratio to the inline stage only', () => {
    const wide = { src: '/wide.png', alt: 'Wide', width: 2984, height: 874 };
    const portrait = { src: '/tall.png', alt: 'Tall', width: 1654, height: 2339 };
    const { container } = render(<Gallery images={[wide, portrait]} />);
    expect(container.querySelector('.case-gallery-stage').style.aspectRatio).toBe('2984 / 874');
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Tall' }));
    expect(container.querySelector('.case-gallery-stage').style.aspectRatio).toBe('4 / 3');
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Tall' }));
    expect(screen.getByRole('dialog').querySelector('.case-gallery-stage').style.aspectRatio).toBe('');
  });
  it('keeps 4:3 for video with no dimensions and still exposes stage geometry', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    const other = { src: '/wide.png', alt: 'Wide', width: 2140, height: 458 };
    const { container } = render(<Gallery images={[video, other]} />);
    expect(container.querySelector('.case-gallery-stage').style.aspectRatio).toBe('4 / 3');
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Wide' }));
    expect(container.querySelector('.case-gallery-stage').style.aspectRatio).toBe('2140 / 458');
  });
  it('uses stage geometry and exposes every image URL in static markup', () => {
    const staticImages = images.map((image, i) => ({ ...image, caption: `Caption ${i + 1}` }));
    const html = renderToStaticMarkup(<Gallery images={staticImages} interactive={false} />);
    expect(html).toContain('case-gallery-stage');
    expect(html).not.toContain('case-study-cover');
    expect(html).not.toContain('aria-label="Previous image"');
    expect(html).not.toContain('aria-label="Next image"');
    staticImages.forEach((image) => expect(html).toContain(`href="${image.src}"`));
    staticImages.forEach((image) => expect(html).toContain(image.caption));
    expect(html.match(/class="case-gallery-thumbnail"/g)).toHaveLength(staticImages.length);
    expect(html).toContain('aspect-ratio:4 / 3');
    expect(renderToStaticMarkup(<Gallery images={[{ src: '/wide.png', alt: 'Wide', width: 2984, height: 874 }, staticImages[1]]} interactive={false} />))
      .toContain('aspect-ratio:2984 / 874');
    expect(readFileSync('src/components/CaseStudyArticle.css', 'utf8'))
      .toMatch(/\.case-gallery-stage \{[^}]*aspect-ratio: 4 \/ 3/);
    expect(readFileSync('src/components/CaseStudyArticle.css', 'utf8'))
      .toMatch(/\.case-gallery-dialog \.case-gallery-stage \{[^}]*aspect-ratio: auto/);
    expect(readFileSync('src/components/CaseStudyArticle.css', 'utf8'))
      .toMatch(/\.case-gallery-thumbnails (?:button, \.case-gallery-thumbnails )?a/);
  });
  it('uses gallery stage geometry on the first client render', () => {
    const html = renderToStaticMarkup(<Gallery images={images} />);
    expect(html).toContain('case-gallery-stage');
    expect(html).not.toContain('case-study-cover');
  });
  it('preserves a single cover without gallery controls', () => {
    render(<Gallery images={[images[0]]} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByRole('link').getAttribute('href')).toBe(images[0].src);
  });
  it('uses a display derivative for a single cover while its link keeps the original', () => {
    const image = compileCaseStudyPublication().find(({ slug }) => slug === 'depth-based-distance-estimation').image;
    render(<Gallery images={[image]} />);
    const link = screen.getByRole('link');
    expect(link.getAttribute('href')).toBe(image.src);
    expect(link.querySelector('img').getAttribute('src')).toBe(caseStudyDisplaySrc(image));
    expect(link.querySelector('img').getAttribute('src')).not.toBe(image.src);
  });
  it('preserves and renders video sources while using the poster as a preview', () => {
    const video = {
      src: '/football-tracking.mp4',
      poster: '/football-tracking.webp',
      alt: 'Tracked football players',
    };
    expect(collectGalleryImages({ gallery: [video], sections: [] })[0]).toEqual(video);
    const { container } = render(<Gallery images={[video]} />);
    const renderedVideo = container.querySelector('video');
    expect(renderedVideo?.getAttribute('src')).toBe(video.src);
    expect(renderedVideo?.getAttribute('poster')).toBe(video.poster);
  });
  it('uses bounded case-study derivatives for previews and keeps synthetic URLs unchanged', () => {
    expect(galleryThumbnailSrc({ src: '/assets/case-studies/n8n-excel-to-json.png' }))
      .toBe('/assets/case-studies/n8n-excel-to-json-thumb-7d0eae27bff6.jpg');
    expect(galleryThumbnailSrc({ src: '/assets/case-studies/yoga-pose.webp' }))
      .toBe('/assets/case-studies/yoga-pose-thumb-734c037c9f53.jpg');
    expect(galleryThumbnailSrc({ src: '/assets/case-studies/n8n-excel-to-json.png', poster: '/preview.webp' }))
      .toBe('/assets/case-studies/n8n-excel-to-json-thumb-7d0eae27bff6.jpg');
    expect(galleryThumbnailSrc({ src: '/assets/case-studies/n8n-python-ai-agents-b11f57c86cd2e19c810cc72df7925d1ac3a65c0aabfcdf29a7298f78c5b6dc82.png' }))
      .toBe('/assets/case-studies/n8n-openai-data-extraction-e6fbcc7caa954b217adfa063990d460059e44d08808ad85c9e8988418920104c-thumb-bd1dc61ef269.jpg');
    expect(caseStudyDisplaySrc({ src: '/assets/case-studies/n8n-python-ai-agents-b11f57c86cd2e19c810cc72df7925d1ac3a65c0aabfcdf29a7298f78c5b6dc82.png' }))
      .toBe('/assets/case-studies/case-study-display-b11f57c86cd2-3d31a82cd9be.webp');
    expect(galleryThumbnailSrc({ src: '/image-0.png', poster: '/preview.webp' })).toBe('/preview.webp');
    expect(galleryThumbnailSrc({ src: '/image-0.png' })).toBe('/image-0.png');
    expect(caseStudyDisplaySrc({ src: '/image-0.png', poster: '/preview.webp' })).toBe('/image-0.png');
    expect(caseStudyDisplaySrc({ src: '/image-0.png' })).toBe('/image-0.png');
  });
  it('uses display derivatives inline while the enlarged image keeps the original', () => {
    const published = compileCaseStudyPublication().find(({ slug }) => slug === 'n8n-openai-data-extraction');
    const [selected, other] = collectGalleryImages(published);
    expect(galleryThumbnailSrc(selected)).not.toBe(selected.src);
    expect(galleryThumbnailSrc(other)).not.toBe(other.src);
    const { container } = render(<Gallery images={[selected, other]} />);
    expect(container.querySelector('.case-gallery-open img')?.getAttribute('src')).toBe(caseStudyDisplaySrc(selected));
    expect(container.querySelector('.case-gallery-open img')?.getAttribute('src')).not.toBe(selected.src);
    expect([...container.querySelectorAll('.case-gallery-thumbnail img')].map((image) => image.getAttribute('src')))
      .toEqual([
        galleryThumbnailSrc(selected),
        galleryThumbnailSrc(other),
      ]);
    fireEvent.click(screen.getByRole('button', { name: `Show image 2: ${other.alt}` }));
    expect(container.querySelector('.case-gallery-open img')?.getAttribute('src')).toBe(caseStudyDisplaySrc(other));
    fireEvent.click(screen.getByRole('button', { name: `Enlarge image: ${other.alt}` }));
    expect(screen.getByLabelText('Enlarged image; scroll to inspect when zoomed').querySelector('img').getAttribute('src')).toBe(other.src);
  });
  it('keeps the original href in the static multi-image fallback', () => {
    const published = compileCaseStudyPublication().find(({ slug }) => slug === 'n8n-openai-data-extraction');
    const selected = collectGalleryImages(published)[0];
    const html = renderToStaticMarkup(<Gallery images={collectGalleryImages(published)} interactive={false} />);
    expect(html).toContain(`href="${selected.src}"`);
    expect(html).toContain(`src="${caseStudyDisplaySrc(selected)}"`);
  });
  it('leaves arrow keys to focused video controls', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    render(<Gallery images={[images[0], video]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Tracked football players' }));
    fireEvent.keyDown(screen.getByLabelText(video.alt), { key: 'ArrowRight' });
    expect(screen.getByText('2 of 2')).toBeTruthy();
  });
  it('ignores swipes that start on native video controls', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    const { container } = render(<Gallery images={[video, images[0]]} />);
    const controls = container.querySelector('video');
    fireEvent.touchStart(controls, { touches: [{ clientX: 240, clientY: 100 }] });
    fireEvent.touchEnd(controls, { changedTouches: [{ clientX: 100, clientY: 105 }] });
    expect(screen.getByText('1 of 2')).toBeTruthy();
  });
  it('keeps the caption flow height unchanged when the client takes over a static render', () => {
    const captioned = images.map((image, i) => ({ ...image, caption: `Caption ${i + 1}` }));
    // Captions inside <noscript> are the no-JS fallback: present in the markup, but no flow height once scripts run.
    const visibleCaptions = (html) => (html.replace(/<noscript>[\s\S]*?<\/noscript>/g, '').match(/case-gallery-caption/g) || []).length;
    const staticHtml = renderToStaticMarkup(<Gallery images={captioned} interactive={false} />);
    const clientHtml = renderToStaticMarkup(<Gallery images={captioned} />);
    captioned.forEach((image) => expect(staticHtml).toContain(image.caption));
    expect(visibleCaptions(staticHtml)).toBe(visibleCaptions(clientHtml));
    expect(visibleCaptions(staticHtml)).toBe(1);
  });
  it('still closes the dialog with Escape while native video controls hold focus', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    render(<Gallery images={[images[0], video]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog.querySelector('[aria-label="Show image 2: Tracked football players"]'));
    fireEvent.keyDown(dialog.querySelector('video'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('restores focus to a remaining control when the opener is replaced by a video', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    render(<Gallery images={[images[0], video]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog.querySelector('[aria-label="Show image 2: Tracked football players"]'));
    fireEvent.click(screen.getByRole('button', { name: 'Close enlarged image' }));
    const gallery = screen.getByRole('region', { name: 'Case study images' });
    expect(screen.queryByRole('button', { name: 'Enlarge image: Tracked football players' })).toBeNull();
    expect(gallery.contains(document.activeElement)).toBe(true);
    expect(document.activeElement.getAttribute('aria-label')).toBe('Show image 2: Tracked football players');
  });
  it('shows only the selected caption in the interactive gallery', () => {
    const captioned = images.slice(0, 2).map((image, i) => ({ ...image, caption: `Caption ${i + 1}` }));
    render(<Gallery images={captioned} />);
    expect(screen.getByText('Caption 1')).toBeTruthy();
    expect(screen.queryByText('Caption 2')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Output' }));
    expect(screen.queryByText('Caption 1')).toBeNull();
    expect(screen.getByText('Caption 2')).toBeTruthy();
  });
  it('hides image zoom controls when a video is selected in the dialog', () => {
    const video = { src: '/football-tracking.mp4', poster: '/football-tracking.webp', alt: 'Tracked football players' };
    render(<Gallery images={[images[0], video]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(dialog.querySelector('[aria-label="Show image 2: Tracked football players"]'));
    expect(screen.queryByRole('button', { name: 'Zoom in' })).toBeNull();
  });
  it('loops and selects thumbnails using accessible controls', () => {
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Previous image' }));
    expect(screen.getByText('3 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByText('1 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show image 2: Output' }));
    expect(screen.getByText('2 of 3')).toBeTruthy();
  });
  it('keeps working navigation outside the evidence stage inline and enlarged', () => {
    render(<Gallery images={images} />);
    const gallery = screen.getByRole('region', { name: 'Case study images' });
    const assertSeparateNavigation = (region) => {
      const stage = region.querySelector('.case-gallery-stage');
      for (const name of ['Previous image', 'Next image']) {
        expect(stage.contains(within(region).getByRole('button', { name }))).toBe(false);
      }
    };
    assertSeparateNavigation(gallery);
    fireEvent.click(within(gallery).getByRole('button', { name: 'Next image' }));
    expect(within(gallery).getByText('2 of 3')).toBeTruthy();

    const opener = within(gallery).getByRole('button', { name: 'Enlarge image: Output' });
    fireEvent.click(opener);
    const dialog = screen.getByRole('dialog');
    assertSeparateNavigation(dialog);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next image' }));
    expect(within(dialog).getByText('3 of 3')).toBeTruthy();
    expect(within(dialog).getByText('100%')).toBeTruthy();
    fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Previous image' }), { key: 'ArrowLeft' });
    expect(within(dialog).getByText('2 of 3')).toBeTruthy();
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });
  it('supports keyboard navigation, enlargement, zoom and Escape focus restoration', () => {
    render(<Gallery images={images} />);
    const opener = screen.getByRole('button', { name: 'Enlarge image: Input' });
    opener.focus();
    fireEvent.keyDown(opener, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Output' }));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByText('150%')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(document.body.style.overflow).toBe('');
  });
  it('scales zoom from the fitted image size, not the viewport width alone', () => {
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const enlarged = screen.getByLabelText('Enlarged image; scroll to inspect when zoomed').querySelector('img');
    expect(enlarged.style.width).toBe('150%');
    expect(enlarged.style.height).toBe('150%');
  });
  it('swipes horizontally without treating vertical scrolling as navigation', () => {
    const { container } = render(<Gallery images={images} />);
    const stage = container.querySelector('.case-gallery-stage');
    fireEvent.touchStart(stage, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 100, clientY: 110 }] });
    expect(screen.getByText('2 of 3')).toBeTruthy();
    fireEvent.touchStart(stage, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 190, clientY: 250 }] });
    expect(screen.getByText('2 of 3')).toBeTruthy();
  });
  it('recenters the zoomed viewport so letterboxed media stays in view', () => {
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const viewport = screen.getByLabelText('Enlarged image; scroll to inspect when zoomed');
    // jsdom has no layout, so stand in for a 3x content box inside a 400x300 viewport.
    Object.entries({ clientWidth: 400, clientHeight: 300, scrollWidth: 1200, scrollHeight: 900 })
      .forEach(([key, value]) => Object.defineProperty(viewport, key, { value, configurable: true }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(viewport.scrollLeft).toBe(400);
    expect(viewport.scrollTop).toBe(300);
  });
  it('allows touch and keyboard panning when enlarged and zoomed', () => {
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    const viewport = screen.getByLabelText('Enlarged image; scroll to inspect when zoomed');
    expect(viewport.parentElement.style.touchAction).toBe('auto');
    fireEvent.keyDown(viewport, { key: 'ArrowRight' });
    expect(screen.getByText('150%')).toBeTruthy();
    expect(screen.getByRole('dialog').textContent).toContain('1 of 3');
    fireEvent.keyDown(viewport, { key: 'Escape' });
    const stage = screen.getByRole('region', { name: 'Case study images' }).querySelector('.case-gallery-stage');
    fireEvent.touchStart(stage, { touches: [{ clientX: 200, clientY: 100 }] });
    fireEvent.touchEnd(stage, { changedTouches: [{ clientX: 100, clientY: 110 }] });
    expect(screen.getByText('2 of 3')).toBeTruthy();
  });
  it('traps modal focus and restores the background when closed', () => {
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const close = screen.getByRole('button', { name: 'Close enlarged image' });
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(document.activeElement.getAttribute('aria-label')).toBe('Show image 3: Workflow');
    fireEvent.keyDown(document.activeElement, { key: 'Tab' });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('region', { name: 'Case study images' }).hasAttribute('inert')).toBe(false);
  });
  it('keeps the portal dialog inside the overlay by sizing it with the border box', () => {
    // The portal renders outside `.case-study-article`, so it cannot inherit that subtree's border-box rule.
    const style = document.createElement('style');
    style.textContent = readFileSync('src/components/CaseStudyArticle.css', 'utf8');
    document.head.append(style);
    render(<Gallery images={images} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge image: Input' }));
    const dialog = screen.getByRole('dialog');
    expect(getComputedStyle(dialog.parentElement).boxSizing).toBe('border-box');
    expect(getComputedStyle(dialog).boxSizing).toBe('border-box');
    expect(getComputedStyle(dialog.querySelector('.case-gallery-thumbnail')).boxSizing).toBe('border-box');
    style.remove();
  });
});
