import React, { useEffect, useId, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { collectionCaseStudies } from '../data/caseStudies.js';
import {
  caseStudyArticleHref,
  consumePendingCollectionReturnFocus,
  DEFAULT_CASE_STUDY_PAGE_SIZE,
  getCollectionReturnFocusSlug,
  getInitialBrowsingState,
  isCollectionArticleOrigin,
  queueCollectionReturnFocus,
  readBrowsingState,
  saveBrowsingState,
  stripCollectionReturnFocusState,
} from '../lib/caseStudyBrowsing.js';
import { useLocale } from '../lib/locale.js';
import { DetectionLabel } from './DetectionFrame.js';
import CaseStudyCard from './CaseStudyCard.js';

const historyRecord = () => {
  const state = typeof history === 'undefined' ? null : history.state;
  return state && typeof state === 'object' ? state : {};
};

const initialVisibleCount = (storyCount) => readBrowsingState({
  storage: null,
  eligibleCount: storyCount,
  pageSize: DEFAULT_CASE_STUDY_PAGE_SIZE,
  snapshot: { loadedCount: historyRecord().loadedCount, scrollY: 0 },
}).loadedCount;

// Native back/forward keeps browser scroll restoration. Explicit article returns use
// a position captured at article navigation, rather than the earlier Load more position.
const persistLoadedPage = (loadedCount) => {
  if (typeof history === 'undefined' || typeof history.replaceState !== 'function') return;
  history.replaceState({ ...historyRecord(), loadedCount }, '');
};

const CaseStudyCollection = ({ stories = collectionCaseStudies, children = null }) => {
  const locale = useLocale();
  const german = locale === 'de';
  const location = useLocation();
  const navigate = useNavigate();
  const navigationType = useNavigationType();
  const resumeRequested = new URLSearchParams(location.search).get('resume') === '1';
  const restorableEntry = resumeRequested || (
    navigationType === 'POP'
    && typeof window !== 'undefined'
    && Boolean(window.history.state?.caseStudyCollection)
  );
  const [initialState] = useState(() => (
    restorableEntry
      ? getInitialBrowsingState({
        eligibleCount: stories.length,
        navigationType: 'POP',
        resume: restorableEntry,
        locale,
        snapshot: typeof window !== 'undefined' ? window.history.state?.caseStudyCollection : undefined,
      })
      : { loadedCount: initialVisibleCount(stories.length), scrollY: 0 }
  ));
  const [visibleCount, setVisibleCount] = useState(initialState.loadedCount);
  const gridRef = useRef(null);
  const gridId = `case-study-grid-${useId()}`;
  // Static HTML is generated in Node (no `window`). It keeps the same six-card layout as the
  // enhanced page (so nothing shifts when React mounts) and adds a <noscript> list of the
  // remaining links, which browsers show only when JavaScript is off.
  const isStaticRender = typeof window === 'undefined';
  const visibleStories = stories.slice(0, visibleCount);
  const hasMore = visibleCount < stories.length;

  const persistBrowsingState = (loadedCount = visibleCount, scrollY = 0) => {
    const savedState = saveBrowsingState(
      { loadedCount, scrollY },
      { eligibleCount: stories.length, locale },
    );
    if (typeof window !== 'undefined') {
      window.history.replaceState({
        ...window.history.state,
        loadedCount,
        caseStudyCollection: savedState,
      }, '');
    }
    return savedState;
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.history.replaceState({
      ...window.history.state,
      loadedCount: initialState.loadedCount,
      caseStudyCollection: initialState,
    }, '');
    return undefined;
  }, [initialState]);

  useEffect(() => {
    if (!resumeRequested) return;
    window.scrollTo({ top: initialState.scrollY, left: 0, behavior: 'instant' });
    const returnFocusSlug = getCollectionReturnFocusSlug(location);
    if (returnFocusSlug) queueCollectionReturnFocus(location.pathname, returnFocusSlug);
    const params = new URLSearchParams(location.search);
    params.delete('resume');
    const search = params.toString();
    navigate(
      { pathname: location.pathname, search: search ? `?${search}` : '', hash: location.hash },
      { replace: true, state: stripCollectionReturnFocusState(location.state) },
    );
    window.history.replaceState({ ...window.history.state, loadedCount: initialState.loadedCount, caseStudyCollection: initialState }, '');
  }, [initialState, resumeRequested, location, navigate]);

  useEffect(() => {
    if (resumeRequested) return undefined;
    const slug = consumePendingCollectionReturnFocus(location.pathname);
    if (!slug) return undefined;
    const target = Array.from(gridRef.current?.querySelectorAll('a[data-case-study-slug]') ?? [])
      .find((link) => link.dataset.caseStudySlug === slug);
    if (!target) return undefined;
    const clearFocusMarker = () => target.removeAttribute('data-collection-return-focus');
    target.setAttribute('data-collection-return-focus', '');
    target.addEventListener('blur', clearFocusMarker, { once: true });
    target.focus({ preventScroll: true });
    return () => {
      target.removeEventListener('blur', clearFocusMarker);
      clearFocusMarker();
    };
  }, [location.pathname, resumeRequested]);

  const saveBeforeArticle = (event) => {
    const link = event.target?.closest?.('a[href]');
    if (link && isCollectionArticleOrigin(new URL(link.href, window.location.href))) {
      persistBrowsingState(visibleCount, window.scrollY);
    }
  };
  const boundary = (...content) => React.createElement(
    'div',
    {
      onClickCapture: saveBeforeArticle,
      onPointerDownCapture: saveBeforeArticle,
      onAuxClickCapture: saveBeforeArticle,
    },
    ...content,
    children,
  );

  if (stories.length === 0) {
    return boundary(
      React.createElement('p', { role: 'status', 'aria-live': 'polite', className: 'mb-6 text-sm text-gray-400' }, german ? '0 von 0 Fallstudien angezeigt' : 'Showing 0 of 0 case studies'),
      React.createElement('p', { className: 'rounded-lg border border-divider bg-white/[0.04] p-8 text-center text-gray-400' }, german ? 'Derzeit sind keine Fallstudien verfügbar.' : 'No case studies are available yet.'),
    );
  }

  const loadMore = () => {
    // The exhausted control stays focusable (aria-disabled, not disabled), so guard clicks.
    if (!hasMore) return;
    setVisibleCount((count) => {
      const next = Math.min(count + DEFAULT_CASE_STUDY_PAGE_SIZE, stories.length);
      persistLoadedPage(next);
      persistBrowsingState(next);
      return next;
    });
  };
  const status = React.createElement(
    'p',
    { role: 'status', 'aria-live': 'polite', className: 'mb-10 text-sm text-gray-400' },
    german
      ? `${visibleStories.length} von ${stories.length} Fallstudien angezeigt`
      : `Showing ${visibleStories.length} of ${stories.length} case studies`,
  );
  const grid = React.createElement(
    'div',
    { id: gridId, ref: gridRef, className: 'grid grid-cols-1 gap-x-8 gap-y-12 md:grid-cols-2 lg:grid-cols-3' },
    visibleStories.map((story, index) => React.createElement(CaseStudyCard, {
      key: story.slug,
      project: story,
      fromCollection: true,
      headingLevel: 2,
      priorityImage: index === 0,
    })),
  );
  const noscriptLinks = isStaticRender && hasMore
    ? React.createElement(
      'noscript',
      null,
      React.createElement(
        'nav',
        { 'aria-label': german ? 'Weitere Fallstudien' : 'More case studies' },
        stories.slice(visibleCount).map((story) => React.createElement('a', {
          key: story.slug,
          href: caseStudyArticleHref(story.slug, { locale }),
          hrefLang: german ? 'en' : undefined,
        }, german ? `${story.germanCard?.title ?? story.title} (auf Englisch)` : story.title)),
      ),
    )
    : null;
  const loadMoreButton = stories.length > DEFAULT_CASE_STUDY_PAGE_SIZE
    ? React.createElement(
      'button',
      {
        type: 'button',
        className: `detection-panel detection-action detection-action--labeled mt-10 inline-flex${german && hasMore ? ' w-40' : ''}`,
        onClick: loadMore,
        // Without JavaScript the button cannot work, so the static markup ships it disabled.
        // Once exhausted it stays focusable via aria-disabled: natively disabling a focused
        // control drops browser focus to the body.
        disabled: isStaticRender,
        'aria-disabled': !hasMore || isStaticRender,
        'aria-controls': gridId,
      },
      React.createElement(DetectionLabel, { 'aria-hidden': true }, hasMore ? (german ? 'WEITERE PROJEKTE' : 'MORE WORK') : (german ? 'ALLE PROJEKTE' : 'ALL WORK SHOWN')),
      hasMore ? (german ? 'Mehr laden' : 'Load more') : (german ? 'Alle Fallstudien angezeigt' : 'All case studies shown'),
    )
    : null;

  return boundary(status, grid, noscriptLinks, loadMoreButton);
};

export default CaseStudyCollection;
