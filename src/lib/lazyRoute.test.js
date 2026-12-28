/**
 * @vitest-environment jsdom
 */
import React, { Suspense } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bindVitePreloadErrorListener,
  cacheBustImportUrl,
  collectRouteStylesheetUrls,
  extractImportSpecifier,
  getFailedPreloadCssUrlsForTests,
  getLazyRouteGeneration,
  classifyAssetFailure,
  lazyRoute,
  loadRouteModule,
  shouldReloadForAssetFailure,
  loadStylesheet,
  noteFailedPreloadCssUrlForTests,
  resetLazyRouteGenerationForTests,
  resolveImportUrl,
  retryLazyRoutes,
  retryRouteStylesheets,
  routeAssetPrefix,
} from './lazyRoute';

function importerWithSource(source, impl) {
  const importer = impl || (() => Promise.resolve({ default: () => null }));
  Object.defineProperty(importer, 'toString', {
    value: () => source,
  });
  return importer;
}

describe('lazyRoute helpers', () => {
  beforeEach(() => {
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
  });

  afterEach(() => {
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('extracts the Vite production chunk specifier from a factory', () => {
    const factory = importerWithSource(
      '()=>Ze(()=>import("./ContactRoute-abc123.js"),__vite__mapDeps([0,1,2]))',
    );
    expect(extractImportSpecifier(factory)).toBe('./ContactRoute-abc123.js');
  });

  it('extracts absolute /src specifiers used in Vite dev', () => {
    const factory = importerWithSource('() => import("/src/pages/ContactRoute.jsx")');
    expect(extractImportSpecifier(factory)).toBe('/src/pages/ContactRoute.jsx');
  });

  it('returns null when the factory has no static import()', () => {
    expect(extractImportSpecifier(() => Promise.reject(new Error('nope')))).toBeNull();
  });

  it('resolves relative chunk specs against the module base URL', () => {
    expect(resolveImportUrl('./ContactRoute-abc.js', 'http://127.0.0.1:3000/assets/index.js'))
      .toBe('http://127.0.0.1:3000/assets/ContactRoute-abc.js');
  });

  it('resolves absolute paths against the page origin', () => {
    expect(resolveImportUrl('/src/pages/ContactRoute.jsx', 'http://127.0.0.1:3000/assets/x.js'))
      .toBe(`${window.location.origin}/src/pages/ContactRoute.jsx`);
  });

  it('appends a cache-busting retry query', () => {
    expect(cacheBustImportUrl('http://127.0.0.1:3000/assets/ContactRoute-abc.js', 2))
      .toBe('http://127.0.0.1:3000/assets/ContactRoute-abc.js?retry=2');
  });

  it('bumps the generation when Retry asks for another import attempt', () => {
    expect(getLazyRouteGeneration()).toBe(0);
    retryLazyRoutes();
    expect(getLazyRouteGeneration()).toBe(1);
    retryLazyRoutes();
    expect(getLazyRouteGeneration()).toBe(2);
  });

  it('derives the route asset prefix from a hashed chunk specifier', () => {
    expect(routeAssetPrefix('./ContactRoute-Dv4Ieurc.js')).toBe('ContactRoute');
    expect(routeAssetPrefix('/assets/Legal-XYZABCDE.js')).toBe('Legal');
    // Vite base64url hashes may include hyphens (8 chars total).
    expect(routeAssetPrefix('./ContactRoute-CFpe8O-z.js')).toBe('ContactRoute');
    expect(routeAssetPrefix('./ContactRoute-D4-jsGsd.css')).toBe('ContactRoute');
  });

  it('classifyAssetFailure marks 404/410 as missing and 5xx as transient', async () => {
    await expect(classifyAssetFailure('http://x/a.js', async () => ({ ok: false, status: 404 }))).resolves.toBe('missing');
    await expect(classifyAssetFailure('http://x/a.js', async () => ({ ok: false, status: 503 }))).resolves.toBe('transient');
    await expect(classifyAssetFailure('http://x/a.js', async () => ({ ok: true, status: 200 }))).resolves.toBe('present');
    await expect(classifyAssetFailure('http://x/a.js', async () => { throw new TypeError('offline'); })).resolves.toBe('unreachable');
  });

  it('shouldReloadForAssetFailure only for missing or present assets', async () => {
    await expect(shouldReloadForAssetFailure('http://x/a.js', async () => ({ ok: false, status: 404 }))).resolves.toBe(true);
    await expect(shouldReloadForAssetFailure('http://x/a.js', async () => ({ ok: true, status: 200 }))).resolves.toBe(true);
    await expect(shouldReloadForAssetFailure('http://x/a.js', async () => ({ ok: false, status: 503 }))).resolves.toBe(false);
    await expect(shouldReloadForAssetFailure('http://x/a.js', async () => { throw new TypeError('offline'); })).resolves.toBe(false);
  });
});

describe('lazyRoute reload fallback (obsolete chunk)', () => {
  beforeEach(() => {
    resetLazyRouteGenerationForTests();
  });

  afterEach(() => {
    resetLazyRouteGenerationForTests();
    vi.restoreAllMocks();
  });

  it('reloads when cache-bust fails but the asset URL is reachable (stale deploy / transitive map)', async () => {
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404 }));
    const importer = importerWithSource(
      '()=>import("./ContactRoute-oldhash.js")',
      () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    const dynamicImport = vi.fn(() => Promise.reject(new Error('404 obsolete chunk')));

    await expect(
      loadRouteModule(importer, 1, 'http://127.0.0.1:3000/assets/index.js', dynamicImport, reload, fetchImpl),
    ).rejects.toThrow(/404 obsolete chunk/);

    expect(dynamicImport).toHaveBeenCalledWith(
      'http://127.0.0.1:3000/assets/ContactRoute-oldhash.js?retry=1',
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload when cache-bust fails while offline (unreachable)', async () => {
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const importer = importerWithSource(
      '()=>import("./ContactRoute-oldhash.js")',
      () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    const dynamicImport = vi.fn(() => Promise.reject(new Error('still offline')));

    await expect(
      loadRouteModule(importer, 1, 'http://127.0.0.1:3000/assets/index.js', dynamicImport, reload, fetchImpl),
    ).rejects.toThrow(/still offline/);

    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload when cache-bust import succeeds', async () => {
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200 }));
    const importer = importerWithSource(
      '()=>import("./ContactRoute-abc.js")',
      () => Promise.reject(new Error('webkit module map')),
    );
    const mod = { default: () => null };
    const dynamicImport = vi.fn(() => Promise.resolve(mod));

    await expect(
      loadRouteModule(importer, 1, 'http://127.0.0.1:3000/assets/index.js', dynamicImport, reload, fetchImpl),
    ).resolves.toBe(mod);

    expect(reload).not.toHaveBeenCalled();
  });
});

describe('lazyRoute CSS dependency retry', () => {
  beforeEach(() => {
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
    bindVitePreloadErrorListener();
  });

  afterEach(() => {
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('records failed CSS preload URLs from vite:preloadError', () => {
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), {
      payload: new Error('Unable to preload CSS for /assets/ContactRoute-D4-jsGsd.css'),
    }));
    expect(getFailedPreloadCssUrlsForTests()).toContain('/assets/ContactRoute-D4-jsGsd.css');
  });

  
  it('scopes failed CSS preloads to the current route prefix', () => {
    noteFailedPreloadCssUrlForTests('/assets/ContactRoute-D4-jsGsd.css');
    noteFailedPreloadCssUrlForTests('/assets/Legal-abc.css');
    const contactUrls = collectRouteStylesheetUrls('./ContactRoute-Dv4Ieurc.js');
    expect(contactUrls.some((u) => u.includes('ContactRoute-'))).toBe(true);
    expect(contactUrls.some((u) => u.includes('Legal-'))).toBe(false);
  });

  it('collects failed and DOM stylesheet URLs for the route prefix', () => {
    noteFailedPreloadCssUrlForTests('/assets/ContactRoute-failed01.css');
    for (const href of ['/assets/ContactRoute-indom002.css', '/assets/Legal-other003.css']) {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      document.head.appendChild(link);
    }

    expect(collectRouteStylesheetUrls('./ContactRoute-Dv4Ieurc.js')).toEqual([
      `${window.location.origin}/assets/ContactRoute-failed01.css`,
      `${window.location.origin}/assets/ContactRoute-indom002.css`,
    ]);
  });

  it('cache-busts and loads route CSS on retry after a failed preload', async () => {
    noteFailedPreloadCssUrlForTests('/assets/ContactRoute-D4-jsGsd.css');

    const appendSpy = vi.spyOn(document.head, 'appendChild');
    appendSpy.mockImplementation((node) => {
      HTMLElement.prototype.appendChild.call(document.head, node);
      if (node.rel === 'stylesheet') {
        queueMicrotask(() => node.dispatchEvent(new Event('load')));
      }
      return node;
    });

    const importer = importerWithSource(
      '()=>Ze(()=>import("./ContactRoute-Dv4Ieurc.js"),__vite__mapDeps([0,1,2]))',
      () => Promise.resolve({ default: () => null }),
    );

    await retryRouteStylesheets(importer, 1);

    const busted = [...document.querySelectorAll('link[rel="stylesheet"]')]
      .map((l) => l.getAttribute('href') || l.href);
    expect(busted.some((href) => href.includes('ContactRoute-D4-jsGsd.css') && href.includes('retry=1'))).toBe(true);
    expect(getFailedPreloadCssUrlsForTests()).toHaveLength(0);
  });

  it('retries CSS deps before the JS import on attempt > 0', async () => {
    noteFailedPreloadCssUrlForTests(`${window.location.origin}/assets/ContactRoute-D4-jsGsd.css`);

    const loadOrder = [];
    const appendSpy = vi.spyOn(document.head, 'appendChild');
    appendSpy.mockImplementation((node) => {
      HTMLElement.prototype.appendChild.call(document.head, node);
      if (node.rel === 'stylesheet') {
        loadOrder.push('css');
        queueMicrotask(() => node.dispatchEvent(new Event('load')));
      }
      return node;
    });

    const importer = importerWithSource(
      '()=>import("./ContactRoute-Dv4Ieurc.js")',
      () => {
        loadOrder.push('js');
        return Promise.resolve({ default: () => null });
      },
    );

    await loadRouteModule(importer, 1, 'http://127.0.0.1:3000/assets/index.js');
    expect(loadOrder[0]).toBe('css');
    expect(loadOrder).toContain('js');
  });

  it('reloads when a reachable obsolete stylesheet still fails on retry', async () => {
    noteFailedPreloadCssUrlForTests('/assets/ContactRoute-D4-jsGsd.css');
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 404 }));

    const appendSpy = vi.spyOn(document.head, 'appendChild');
    appendSpy.mockImplementation((node) => {
      HTMLElement.prototype.appendChild.call(document.head, node);
      if (node.rel === 'stylesheet') {
        queueMicrotask(() => node.dispatchEvent(new Event('error')));
      }
      return node;
    });

    const importer = importerWithSource(
      '()=>import("./ContactRoute-Dv4Ieurc.js")',
      () => Promise.resolve({ default: () => null }),
    );

    await expect(
      loadRouteModule(
        importer,
        1,
        'http://127.0.0.1:3000/assets/index.js',
        (url) => import(/* @vite-ignore */ url),
        reload,
        fetchImpl,
      ),
    ).rejects.toThrow(/Stale route stylesheet/);

    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('keeps the error path when stylesheet retry fails while offline (no unstyled render)', async () => {
    noteFailedPreloadCssUrlForTests('/assets/ContactRoute-D4-jsGsd.css');
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => { throw new TypeError('Failed to fetch'); });

    const appendSpy = vi.spyOn(document.head, 'appendChild');
    appendSpy.mockImplementation((node) => {
      HTMLElement.prototype.appendChild.call(document.head, node);
      if (node.rel === 'stylesheet') {
        queueMicrotask(() => node.dispatchEvent(new Event('error')));
      }
      return node;
    });

    const importer = importerWithSource(
      '()=>import("./ContactRoute-Dv4Ieurc.js")',
      () => Promise.resolve({ default: () => null }),
    );

    await expect(
      loadRouteModule(
        importer,
        1,
        'http://127.0.0.1:3000/assets/index.js',
        (url) => import(/* @vite-ignore */ url),
        reload,
        fetchImpl,
      ),
    ).rejects.toThrow(/Unable to load CSS/);

    expect(reload).not.toHaveBeenCalled();
  });

  it('does not reload on transient HTTP errors during cache-bust failure', async () => {
    const reload = vi.fn();
    const fetchImpl = vi.fn(async () => ({ ok: false, status: 503 }));
    const importer = importerWithSource(
      '()=>import("./ContactRoute-oldhash.js")',
      () => Promise.reject(new Error('Failed to fetch dynamically imported module')),
    );
    const dynamicImport = vi.fn(() => Promise.reject(new Error('503 upstream')));

    await expect(
      loadRouteModule(importer, 1, 'http://127.0.0.1:3000/assets/index.js', dynamicImport, reload, fetchImpl),
    ).rejects.toThrow(/503 upstream/);

    expect(reload).not.toHaveBeenCalled();
  });

  it('loadStylesheet resolves when the link fires load', async () => {
    const pending = loadStylesheet(`${window.location.origin}/assets/ContactRoute-x.css?retry=1`);
    const link = document.querySelector('link[rel="stylesheet"]');
    expect(link).toBeTruthy();
    link.dispatchEvent(new Event('load'));
    await expect(pending).resolves.toBeUndefined();
  });
});

class TestErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidUpdate(prevProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    return this.state.hasError
      ? React.createElement('p', { role: 'alert' }, 'Route failed')
      : this.props.children;
  }
}

function renderLazyElement(element, { resetKey = 0, strict = false } = {}) {
  const tree = React.createElement(
    TestErrorBoundary,
    { resetKey },
    React.createElement(
      Suspense,
      { fallback: React.createElement('p', null, 'Loading route') },
      element,
    ),
  );
  return strict ? React.createElement(React.StrictMode, null, tree) : tree;
}

function spyOnStylesheetAppends() {
  const appendedHrefs = [];
  const spy = vi.spyOn(document.head, 'appendChild').mockImplementation((node) => {
    HTMLElement.prototype.appendChild.call(document.head, node);
    if (node.rel === 'stylesheet') {
      appendedHrefs.push(node.getAttribute('href') || node.href);
      queueMicrotask(() => node.dispatchEvent(new Event('load')));
    }
    return node;
  });
  return { appendedHrefs, spy };
}

describe('lazyRoute component retry lifecycle', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
  });

  afterEach(() => {
    cleanup();
    resetLazyRouteGenerationForTests();
    document.head.innerHTML = '';
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('starts a fresh route at attempt 0 even after an unrelated route retried', async () => {
    const { appendedHrefs } = spyOnStylesheetAppends();
    const BrokenRoute = lazyRoute(() => Promise.reject(new Error('offline')));
    const FreshRoute = lazyRoute(importerWithSource(
      '()=>import("./Legal-12345678.js")',
      () => Promise.resolve({ default: () => React.createElement('h1', null, 'Fresh Legal') }),
    ));

    render(renderLazyElement(React.createElement(BrokenRoute)));
    await screen.findByRole('alert');

    act(() => {
      retryLazyRoutes();
    });
    expect(getLazyRouteGeneration()).toBe(1);

    // If FreshRoute erroneously started at attempt > 0, retryRouteStylesheets would append a ?retry= link.
    noteFailedPreloadCssUrlForTests('/assets/Legal-12345678.css');
    render(renderLazyElement(React.createElement(FreshRoute)));
    expect(await screen.findByRole('heading', { name: 'Fresh Legal' })).toBeTruthy();
    expect(appendedHrefs).toEqual([]);
  });

  it('reuses a recovered module across unmount and remount without re-importing', async () => {
    let shouldFail = true;
    const importer = vi.fn(() => (
      shouldFail
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ default: () => React.createElement('h1', null, 'Recovered Contact') })
    ));
    const RecoverableRoute = lazyRoute(importer);

    const view = render(renderLazyElement(React.createElement(RecoverableRoute), { resetKey: 0 }));
    await screen.findByRole('alert');
    expect(importer).toHaveBeenCalledTimes(1);

    shouldFail = false;
    act(() => {
      retryLazyRoutes();
    });
    view.rerender(renderLazyElement(React.createElement(RecoverableRoute), { resetKey: 1 }));
    expect(await screen.findByRole('heading', { name: 'Recovered Contact' })).toBeTruthy();
    expect(importer).toHaveBeenCalledTimes(2);

    view.unmount();
    render(renderLazyElement(React.createElement(RecoverableRoute), { resetKey: 0 }));
    expect(await screen.findByRole('heading', { name: 'Recovered Contact' })).toBeTruthy();
    expect(importer).toHaveBeenCalledTimes(2);
  });

  it('advances a failed retry to attempt 2 on the next Retry', async () => {
    const { appendedHrefs } = spyOnStylesheetAppends();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline'); }));
    let failuresRemaining = 2;
    const importer = importerWithSource(
      '()=>import("./GammaRoute-12345678.js")',
      () => {
        if (failuresRemaining > 0) {
          failuresRemaining -= 1;
          return Promise.reject(new Error('still offline'));
        }
        return Promise.resolve({ default: () => React.createElement('h1', null, 'Gamma Recovered') });
      },
    );
    const GammaRoute = lazyRoute(importer);
    noteFailedPreloadCssUrlForTests('/assets/GammaRoute-12345678.css');

    const view = render(renderLazyElement(React.createElement(GammaRoute), { resetKey: 0 }));
    await screen.findByRole('alert');
    expect(appendedHrefs).toEqual([]);

    act(() => {
      retryLazyRoutes();
    });
    view.rerender(renderLazyElement(React.createElement(GammaRoute), { resetKey: 1 }));
    await screen.findByRole('alert');
    expect(appendedHrefs.map((href) => new URL(href, window.location.origin).searchParams.get('retry'))).toEqual(['1']);

    act(() => {
      retryLazyRoutes();
    });
    view.rerender(renderLazyElement(React.createElement(GammaRoute), { resetKey: 2 }));
    expect(await screen.findByRole('heading', { name: 'Gamma Recovered' })).toBeTruthy();
    expect(appendedHrefs.map((href) => new URL(href, window.location.origin).searchParams.get('retry'))).toEqual(['1', '2']);
  });

  it('keeps LazyRoute rendering pure under React.StrictMode', async () => {
    const { appendedHrefs } = spyOnStylesheetAppends();
    let shouldFail = true;
    const importer = vi.fn(importerWithSource(
      '()=>import("./StrictRoute-12345678.js")',
      () => (
        shouldFail
          ? Promise.reject(new Error('offline'))
          : Promise.resolve({ default: () => React.createElement('h1', null, 'Strict Ready') })
      ),
    ));
    const StrictRoute = lazyRoute(importer);
    noteFailedPreloadCssUrlForTests('/assets/StrictRoute-12345678.css');

    const view = render(renderLazyElement(React.createElement(StrictRoute), { resetKey: 0, strict: true }));
    await screen.findByRole('alert');
    expect(importer).toHaveBeenCalledTimes(1);

    shouldFail = false;
    act(() => {
      retryLazyRoutes();
    });
    view.rerender(renderLazyElement(React.createElement(StrictRoute), { resetKey: 1, strict: true }));
    expect(await screen.findByRole('heading', { name: 'Strict Ready' })).toBeTruthy();
    expect(importer).toHaveBeenCalledTimes(2);
    expect(appendedHrefs.map((href) => new URL(href, window.location.origin).searchParams.get('retry'))).toEqual(['1']);
  });

  it('ignores a stale async rejection settling after resetLazyRouteGenerationForTests', async () => {
    const { appendedHrefs } = spyOnStylesheetAppends();
    let rejectFirst;
    let callCount = 0;
    const importer = importerWithSource(
      '()=>import("./ResetRoute-12345678.js")',
      () => {
        callCount += 1;
        if (callCount === 1) {
          return new Promise((_resolve, reject) => {
            rejectFirst = reject;
          });
        }
        return Promise.resolve({ default: () => React.createElement('h1', null, 'Clean Reset') });
      },
    );
    const ResetRoute = lazyRoute(importer);

    const view = render(renderLazyElement(React.createElement(ResetRoute)));
    expect(screen.getByText('Loading route')).toBeTruthy();
    view.unmount();

    resetLazyRouteGenerationForTests();
    rejectFirst(new Error('stale rejection'));
    await Promise.resolve();
    await Promise.resolve();

    // Even if another Retry runs afterward, the reset factory must not have been marked failed by the stale rejection.
    act(() => {
      retryLazyRoutes();
    });
    noteFailedPreloadCssUrlForTests('/assets/ResetRoute-12345678.css');

    render(renderLazyElement(React.createElement(ResetRoute)));
    expect(await screen.findByRole('heading', { name: 'Clean Reset' })).toBeTruthy();
    expect(appendedHrefs).toEqual([]);
  });
});
