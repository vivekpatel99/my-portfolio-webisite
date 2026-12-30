/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { StaticRouter } from 'react-router-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CASE_STUDY_BROWSING_STORAGE_KEY,
  clearBrowsingState,
  clearPendingCollectionReturnFocus,
} from '../lib/caseStudyBrowsing.js';
import CaseStudies from '../pages/CaseStudies.jsx';
import Project from '../pages/Project.jsx';
import CaseStudyCollection from './CaseStudyCollection.js';
import ScrollToTop from './ScrollToTop.jsx';

const stories = [
  { slug: 'newer', title: 'Newer synthetic story', summary: 'Newer summary', completedAt: '2026-08' },
  { slug: 'older', title: 'Older synthetic story', summary: 'Older summary', completedAt: '2024-01' },
];

const manyStories = (count) => Array.from({ length: count }, (_, index) => ({
  slug: `many-${index}`,
  title: `Many synthetic story ${index}`,
  summary: 'Synthetic summary',
  completedAt: '2025-01',
}));

describe('CaseStudyCollection', () => {
  afterEach(() => {
    cleanup();
    clearBrowsingState({ storage: window.sessionStorage });
    clearBrowsingState({ storage: window.sessionStorage, locale: 'de' });
    clearPendingCollectionReturnFocus();
    history.replaceState(null, '');
  });

  it('renders the supplied stories in completion order in a responsive grid', () => {
    const { container } = render(
      <MemoryRouter>
        <CaseStudyCollection stories={stories} />
      </MemoryRouter>,
    );

    expect(screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual([
      'Newer synthetic story',
      'Older synthetic story',
    ]);
    expect(container.querySelector('.grid.grid-cols-1')).toBeTruthy();
    expect(container.querySelector('.md\\:grid-cols-2.lg\\:grid-cols-3')).toBeTruthy();
  });

  it('prioritizes only the first collection cover', () => {
    const storiesWithImages = stories.map((story, index) => ({
      ...story,
      image: {
        src: `/synthetic-cover-${index}.png`,
        alt: `Synthetic cover ${index}`,
        width: 1280,
        height: 720,
      },
    }));
    render(<MemoryRouter><CaseStudyCollection stories={storiesWithImages} /></MemoryRouter>);

    const [first, second] = screen.getAllByRole('img');
    expect(first.getAttribute('loading')).toBe('eager');
    expect(first.getAttribute('fetchpriority')).toBe('high');
    expect(second.getAttribute('loading')).toBe('lazy');
    expect(second.hasAttribute('fetchpriority')).toBe(false);
  });

  it('renders a readable empty state', () => {
    render(
      <MemoryRouter>
        <CaseStudyCollection stories={[]} />
      </MemoryRouter>,
    );

    expect(screen.getByText('No case studies are available yet.')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('Showing 0 of 0 case studies');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
  });

  it.each([3, 4, 6])('shows all %i stories without a redundant loading control', (count) => {
    const smallStories = Array.from({ length: count }, (_, index) => ({
      slug: `small-${index}`,
      title: `Small synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    render(<MemoryRouter><CaseStudyCollection stories={smallStories} /></MemoryRouter>);

    expect(screen.getAllByRole('article')).toHaveLength(count);
    expect(screen.getByRole('status').textContent).toBe(`Showing ${count} of ${count} case studies`);
    expect(screen.queryByRole('button', { name: /load more|all case studies shown/i })).toBeNull();
  });

  it('loads twenty stories in 6, 12, 18, 20 increments and retains button focus', async () => {
    const user = userEvent.setup();
    const manyStories = Array.from({ length: 20 }, (_, index) => ({
      slug: `many-${index}`,
      title: `Many synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    render(<MemoryRouter><CaseStudyCollection stories={manyStories} /></MemoryRouter>);
    const button = screen.getByRole('button', { name: 'Load more' });

    for (const expected of [6, 12, 18]) {
      expect(screen.getAllByRole('article')).toHaveLength(expected);
      expect(screen.getByRole('status').textContent).toBe(`Showing ${expected} of 20 case studies`);
      await user.click(button);
      expect(document.activeElement).toBe(button);
    }

    expect(screen.getAllByRole('article')).toHaveLength(20);
    expect(screen.getByRole('status').textContent).toBe('Showing 20 of 20 case studies');
    expect(screen.getByRole('button', { name: 'All case studies shown' })).toBe(button);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
  });

  it('loads thirty stories in six-card increments until exhausted', async () => {
    const user = userEvent.setup();
    const stories30 = Array.from({ length: 30 }, (_, index) => ({
      slug: `thirty-${index}`,
      title: `Thirty synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    render(<MemoryRouter><CaseStudyCollection stories={stories30} /></MemoryRouter>);
    const button = screen.getByRole('button', { name: 'Load more' });

    for (const expected of [12, 18, 24, 30]) {
      await user.click(button);
      expect(screen.getAllByRole('article')).toHaveLength(expected);
    }
    expect(screen.getByRole('button', { name: 'All case studies shown' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('keeps a numeric history snapshot across collection rerenders', async () => {
    const user = userEvent.setup();
    const stories20 = Array.from({ length: 20 }, (_, index) => ({
      slug: `snapshot-${index}`,
      title: `Snapshot synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    render(<MemoryRouter><CaseStudyCollection stories={stories20} /></MemoryRouter>);

    expect(window.history.state.caseStudyCollection).toEqual({ loadedCount: 6, scrollY: 0 });
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(window.history.state.caseStudyCollection).toEqual({ loadedCount: 12, scrollY: 0 });
    expect(JSON.parse(window.sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY))).toEqual({ loadedCount: 12, scrollY: 0 });
  });

  it('leaves native restoration intact for a collection entry with a generic snapshot', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    window.history.replaceState({ caseStudyCollection: { loadedCount: 12, scrollY: 0 } }, '');
    render(<MemoryRouter initialEntries={['/case-studies/']}><CaseStudyCollection stories={manyStories(12)} /></MemoryRouter>);
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it('resume=1 with history snapshot prefers snapshot over stale session', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const stories20 = Array.from({ length: 20 }, (_, index) => ({
      slug: `resume-${index}`,
      title: `Resume synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    window.sessionStorage.setItem(
      CASE_STUDY_BROWSING_STORAGE_KEY,
      JSON.stringify({ loadedCount: 18, scrollY: 900 }),
    );
    window.history.replaceState({ caseStudyCollection: { loadedCount: 12, scrollY: 420 } }, '');

    render(
      <MemoryRouter initialEntries={['/case-studies/?resume=1']}>
        <CaseStudyCollection stories={stories20} />
      </MemoryRouter>,
    );

    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(window.history.state.caseStudyCollection).toEqual({ loadedCount: 12, scrollY: 420 });
    expect(scrollTo).toHaveBeenCalledWith({ top: 420, left: 0, behavior: 'instant' });
    scrollTo.mockRestore();
  });

  it('persists browsing state on pointerdown and auxclick before navigation', () => {
    const stories20 = Array.from({ length: 20 }, (_, index) => ({
      slug: `persist-${index}`,
      title: `Persist synthetic story ${index}`,
      summary: 'Synthetic summary',
      completedAt: '2025-01',
    }));
    render(<MemoryRouter><CaseStudyCollection stories={stories20} /></MemoryRouter>);
    const link = screen.getAllByRole('link', { name: /read case study/i })[0];

    link.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    expect(JSON.parse(window.sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY))).toEqual({ loadedCount: 6, scrollY: 0 });

    window.sessionStorage.clear();
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(240);
    try {
      link.dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
      expect(JSON.parse(window.sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY))).toEqual({ loadedCount: 6, scrollY: 240 });
    } finally {
      scrollY.mockRestore();
    }
  });

  it.each([[manyStories(12), 6], [[], 0]])('saves departures from child card groups and ignores other child links', (coreStories, loadedCount) => {
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1388.5);
    render(<MemoryRouter><CaseStudyCollection stories={coreStories}>
      <a href="/elsewhere/">Unrelated</a>
      <a href="/project/child/?from=collection">Child card</a>
    </CaseStudyCollection></MemoryRouter>);

    screen.getByRole('link', { name: 'Unrelated' }).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY)).toBeNull();
    screen.getByRole('link', { name: 'Child card' }).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(JSON.parse(sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY))).toEqual({ loadedCount, scrollY: 1388.5 });
    scrollY.mockRestore();
  });

  it('captures the current position when opening a card and restores it on explicit return', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1260);
    const first = render(<MemoryRouter><CaseStudyCollection stories={manyStories(12)} /></MemoryRouter>);
    const link = screen.getAllByRole('link', { name: /read case study/i })[0];
    link.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(JSON.parse(sessionStorage.getItem(CASE_STUDY_BROWSING_STORAGE_KEY)).scrollY).toBe(1260);
    first.unmount();
    history.replaceState({}, '');
    render(<MemoryRouter initialEntries={['/case-studies/?resume=1']}><CaseStudyCollection stories={manyStories(12)} /></MemoryRouter>);
    expect(scrollTo).toHaveBeenCalledWith({ top: 1260, left: 0, behavior: 'instant' });
    scrollY.mockRestore();
    scrollTo.mockRestore();
  });

  it('consumes explicit resume without losing unrelated URL parameters', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    sessionStorage.setItem(CASE_STUDY_BROWSING_STORAGE_KEY, JSON.stringify({ loadedCount: 12, scrollY: 1260 }));
    const Location = () => {
      const location = useLocation();
      return <output data-testid="collection-location">{location.pathname}{location.search}{location.hash}</output>;
    };
    render(<MemoryRouter initialEntries={['/case-studies/?resume=1&source=test#collection']}>
      <CaseStudyCollection stories={manyStories(12)} /><Location />
    </MemoryRouter>);
    expect(screen.getByTestId('collection-location').textContent).toBe('/case-studies/?source=test#collection');
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(history.state.loadedCount).toBe(12);
    scrollTo.mockRestore();
  });

  it('does not write history on scroll', () => {
    const replaceState = vi.spyOn(window.history, 'replaceState');
    render(<MemoryRouter><CaseStudyCollection stories={manyStories(20)} /></MemoryRouter>);
    replaceState.mockClear();

    window.dispatchEvent(new Event('scroll'));
    window.dispatchEvent(new Event('scroll'));

    expect(replaceState).not.toHaveBeenCalled();
    replaceState.mockRestore();
  });

  it('renders through a StaticRouter for server generated markup', () => {
    const markup = renderToStaticMarkup(
      <StaticRouter location="/case-studies">
        <CaseStudyCollection stories={[stories[0]]} />
      </StaticRouter>,
    );

    expect(markup).toContain('Newer synthetic story');
    expect(markup).toContain('href="/project/newer/?from=collection"');
  });

  it('restores twelve cards after load more remount', async () => {
    const user = userEvent.setup();
    const stories12 = manyStories(12);
    const first = render(<MemoryRouter><CaseStudyCollection stories={stories12} /></MemoryRouter>);
    expect(screen.getAllByRole('article')).toHaveLength(6);
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(history.state.loadedCount).toBe(12);
    first.unmount();

    render(<MemoryRouter><CaseStudyCollection stories={stories12} /></MemoryRouter>);
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(screen.getByRole('status').textContent).toBe('Showing 12 of 12 case studies');
  });

  it('restores twelve cards from the history snapshot on Back', async () => {
    const user = userEvent.setup();
    const Article = () => {
      const navigate = useNavigate();
      return <button type="button" onClick={() => navigate(-1)}>Back</button>;
    };
    render(
      <MemoryRouter initialEntries={['/case-studies/']}>
        <Routes>
          <Route path="/case-studies" element={<CaseStudyCollection stories={manyStories(12)} />} />
          <Route path="/project/:slug" element={<Article />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(screen.getAllByRole('article')).toHaveLength(12);

    await user.click(screen.getAllByRole('link', { name: /read case study/i })[0]);
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    // MemoryRouter leaves window.history alone. Keep only the collection snapshot at
    // twelve, so neither the page count nor session storage can restore it.
    expect(history.state.caseStudyCollection.loadedCount).toBe(12);
    history.replaceState({ ...history.state, loadedCount: 6 }, '');
    window.sessionStorage.clear();

    await user.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getAllByRole('article')).toHaveLength(12);
  });

  it('restores the loaded count without overriding native scroll restoration', async () => {
    // Only the page count is remembered. Scroll position is left to the browser, because a
    // position saved at Load more time is stale once the visitor scrolls on and leaves another way.
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    history.replaceState({ loadedCount: 12, other: 'kept' }, '');
    render(<MemoryRouter><CaseStudyCollection stories={manyStories(20)} /></MemoryRouter>);
    expect(screen.getAllByRole('article')).toHaveLength(12);
    expect(scrollTo).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Load more' }));
    expect(history.state.loadedCount).toBe(18);
    expect(history.state.other).toBe('kept');
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
  });

  it('keeps the six-card layout in static markup and lists the rest in a visible noscript nav', () => {
    // The static generator runs in Node without `window`. The layout must match the enhanced page
    // (no shift when React mounts), yet no-JS visitors must still see and use every link.
    vi.stubGlobal('window', undefined);
    const stories8 = manyStories(8);
    let markup;
    try {
      markup = renderToStaticMarkup(
        <StaticRouter location="/case-studies">
          <CaseStudyCollection stories={stories8} />
        </StaticRouter>,
      );
    } finally {
      vi.unstubAllGlobals();
    }
    const hrefs = [...markup.matchAll(/href="\/project\/([^"/?]+)\/(?:\?from=collection)?"/g)].map((match) => match[1]);

    expect(new Set(hrefs).size).toBe(8);
    stories8.forEach((story) => expect(markup).toContain(`href="/project/${story.slug}/`));
    expect(markup).not.toMatch(/\shidden=/);
    expect(markup).toContain('Showing 6 of 8 case studies');
    expect(markup.match(/<article/g)).toHaveLength(6);
    const noscript = markup.match(/<noscript>(.*?)<\/noscript>/)[1];
    expect(noscript).toMatch(/^<nav /);
    expect([...noscript.matchAll(/href="\/project\/([^"]+)\/"/g)].map((m) => m[1])).toEqual(['many-6', 'many-7']);
    // A Load more button that cannot work without JavaScript must not look clickable.
    expect(markup).toMatch(/<button[^>]*\bdisabled=""/);
  });

  it('omits the noscript nav from the interactive render', () => {
    const { container } = render(<MemoryRouter><CaseStudyCollection stories={manyStories(8)} /></MemoryRouter>);
    expect(container.querySelector('noscript')).toBeNull();
    expect(screen.getByRole('button', { name: 'Load more' }).disabled).toBe(false);
  });

  it.each([
    ['saved count below the page size', 3, 12, 6],
    ['saved legacy 10-card count', 10, 12, 10],
    ['oversized saved count', 99, 12, 12],
    ['zero saved count', 0, 12, 6],
    ['negative saved count', -4, 12, 6],
    ['fractional saved count', 7.5, 12, 6],
    ['string saved count', '10', 12, 6],
    ['NaN saved count', Number.NaN, 12, 6],
  ])('clamps history loadedCount consistently with caseStudyBrowsing for %s', (_label, savedCount, totalCount, expected) => {
    history.replaceState({ loadedCount: savedCount }, '');
    render(<MemoryRouter><CaseStudyCollection stories={manyStories(totalCount)} /></MemoryRouter>);

    expect(screen.getAllByRole('article')).toHaveLength(expected);
    expect(screen.getByRole('status').textContent).toBe(`Showing ${expected} of ${totalCount} case studies`);
  });

  it('clamps saved history loadedCount to 0 for an empty collection', () => {
    history.replaceState({ loadedCount: 10 }, '');
    render(<MemoryRouter><CaseStudyCollection stories={[]} /></MemoryRouter>);

    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByRole('status').textContent).toBe('Showing 0 of 0 case studies');
    expect(screen.getByText('No case studies are available yet.')).toBeTruthy();
  });

  it.each([
    {
      label: 'EN',
      collectionPath: '/case-studies/',
      loadMoreName: 'Load more',
      returnLinkName: '← View case studies',
    },
    {
      label: 'DE',
      collectionPath: '/de/case-studies/',
      loadMoreName: 'Mehr laden',
      returnLinkName: 'Fallstudien auf Deutsch',
    },
  ])('restores originating card focus across the CaseStudies key remount and ScrollToTop frame ($label)', async ({
    collectionPath,
    loadMoreName,
    returnLinkName,
  }) => {
    const user = userEvent.setup();
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const scrollY = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(1180.5);
    const focusSpy = vi.spyOn(HTMLElement.prototype, 'focus');
    const frames = new Map();
    let nextFrame = 0;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => frames.delete(id));
    const flushFrames = () => act(() => {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(0));
    });

    let navigate;
    const Probe = () => {
      const location = useLocation();
      navigate = useNavigate();
      return (
        <>
          <output data-testid="probe-url">{`${location.pathname}${location.search}${location.hash}`}</output>
          <output data-testid="probe-state">{JSON.stringify(location.state)}</output>
        </>
      );
    };

    try {
      render(
        <MemoryRouter initialEntries={[collectionPath]}>
          <ScrollToTop />
          <main id="main-content">
            <Routes>
              <Route path="/case-studies" element={<CaseStudies />} />
              <Route path="/de/case-studies" element={<CaseStudies />} />
              <Route path="/project/:projectId" element={<Project />} />
              <Route path="/contact" element={<div>Contact</div>} />
            </Routes>
          </main>
          <Probe />
        </MemoryRouter>,
      );

      await user.click(screen.getByRole('button', { name: loadMoreName }));
      expect(screen.getAllByRole('article')).toHaveLength(12);

      const targetSlug = 'python-ci-workflow-automation';
      const cardBefore = document.querySelector(`a[data-case-study-slug="${targetSlug}"]`);
      expect(cardBefore).toBeTruthy();

      await user.click(cardBefore);
      flushFrames();
      expect(screen.getByTestId('probe-url').textContent).toMatch(new RegExp(`^/project/${targetSlug}/`));

      scrollTo.mockClear();
      focusSpy.mockClear();

      await user.click(screen.getByRole('link', { name: returnLinkName }));
      expect(screen.getByTestId('probe-url').textContent).toBe(collectionPath);
      expect(screen.getByTestId('probe-state').textContent).toBe('null');
      expect(screen.getAllByRole('article')).toHaveLength(12);
      expect(scrollTo).toHaveBeenCalledTimes(1);
      expect(scrollTo).toHaveBeenCalledWith({ top: 1180.5, left: 0, behavior: 'instant' });

      const returnedCard = document.querySelector(`a[data-case-study-slug="${targetSlug}"]`);
      expect(returnedCard).toBeTruthy();
      expect(document.activeElement).toBe(returnedCard);
      expect(returnedCard.hasAttribute('data-collection-return-focus')).toBe(true);
      expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });

      // ScrollToTop's animation frame must preserve the restored card focus.
      flushFrames();
      expect(document.activeElement).toBe(returnedCard);

      // Blur removes the one-shot return-focus marker.
      act(() => returnedCard.blur());
      expect(returnedCard.hasAttribute('data-collection-return-focus')).toBe(false);

      // Navigating away and pressing Back must not re-focus the originating card.
      act(() => navigate('/contact'));
      flushFrames();
      act(() => navigate(-1));
      flushFrames();
      expect(screen.getByTestId('probe-url').textContent).toBe(collectionPath);
      expect(screen.getByTestId('probe-state').textContent).toBe('null');
      expect(document.activeElement).toBe(document.getElementById('main-content'));
    } finally {
      raf.mockRestore();
      caf.mockRestore();
      focusSpy.mockRestore();
      scrollY.mockRestore();
      scrollTo.mockRestore();
    }
  });

  it('falls back cleanly to #main-content when returnFocusSlug is not rendered in the grid', () => {
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    const frames = new Map();
    let nextFrame = 0;
    const raf = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    });
    const caf = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => frames.delete(id));
    const flushFrames = () => act(() => {
      const callbacks = [...frames.values()];
      frames.clear();
      callbacks.forEach((callback) => callback(0));
    });

    let navigate;
    const NavigateProbe = () => {
      navigate = useNavigate();
      return null;
    };

    try {
      render(
        <MemoryRouter initialEntries={['/project/missing/']}>
          <ScrollToTop />
          <NavigateProbe />
          <main id="main-content">
            <Routes>
              <Route path="/project/:projectId" element={<div>Article</div>} />
              <Route path="/case-studies" element={<CaseStudies />} />
            </Routes>
          </main>
        </MemoryRouter>,
      );

      act(() => navigate('/case-studies/?resume=1', { state: { returnFocusSlug: 'nonexistent-slug' } }));
      flushFrames();
      expect(document.activeElement).toBe(document.getElementById('main-content'));
    } finally {
      raf.mockRestore();
      caf.mockRestore();
      scrollTo.mockRestore();
    }
  });
});
