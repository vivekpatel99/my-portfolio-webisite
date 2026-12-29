// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SENSITIVE_TELEMETRY_SELECTOR,
  SENSITIVE_TELEMETRY_TAG,
  SENSITIVE_TELEMETRY_TAG_VALUE,
} from './sensitiveTelemetry';

vi.mock('@/lib/convexClient', () => ({ convexDeploymentOrigin: 'https://test.convex.cloud' }));

let release;
let sdk;
let flush;
let load;
let scope;
let replayStop;
let replayStart;
let clientOptions;
let send;

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('VITE_SENTRY_DSN', 'test-dsn');
  const gate = new Promise((resolve) => { release = resolve; });
  flush = vi.fn(() => Promise.resolve(true));
  replayStop = vi.fn(() => Promise.resolve());
  replayStart = vi.fn();
  clientOptions = { enabled: true, tracesSampleRate: 0.2 };
  send = vi.fn(() => Promise.resolve({ statusCode: 200 }));
  scope = { setTag: vi.fn(), clearBreadcrumbs: vi.fn() };
  const client = {
    flush,
    getOptions: () => clientOptions,
    getDsn: () => 'synthetic-dsn',
    addIntegration: vi.fn((integration) => {
      integration._replay = { initializeSampling: replayStart, startRecording: vi.fn(), stop: replayStop };
      integration._replay.initializeSampling();
    }),
  };
  sdk = {
    init: vi.fn((options) => { clientOptions.tracePropagationTargets = options.tracePropagationTargets; }),
    browserTracingIntegration: vi.fn(() => 'tracing'),
    getDefaultIntegrations: () => [{ name: 'BrowserSession' }, { name: 'GlobalHandlers' }],
    replayIntegration(options) {
      sdk.replayOptions = options;
      return {
        flush: vi.fn(),
        stop: replayStop,
        getReplayId: () => 'synthetic-replay',
      };
    },
    makeFetchTransport: () => ({ send, flush: () => Promise.resolve(true) }),
    getClient: () => client,
    getRootSpan: (span) => span,
    getIsolationScope: () => scope,
    getCurrentScope: () => scope,
    withScope: vi.fn((callback) => callback(scope)),
    captureException: vi.fn(),
  };
  load = vi.fn(async () => { await gate; return sdk; });
  vi.doMock('@sentry/react', load);
});

afterEach(() => {
  release();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  vi.doUnmock('@sentry/react');
});

describe('deferred Sentry SDK', () => {
  it('does not load the SDK before consent or without a configured DSN', async () => {
    vi.stubEnv('VITE_SENTRY_DSN', '');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const telemetry = await import('./sentryTelemetry');
    telemetry.closeSentryTelemetry();
    expect(load).not.toHaveBeenCalled();
    await telemetry.initializeSentryTelemetry();
    expect(load).not.toHaveBeenCalled();
  });

  it('deduplicates loading and preserves privacy and sampling options', async () => {
    const telemetry = await import('./sentryTelemetry');
    expect(load).not.toHaveBeenCalled();
    const first = telemetry.initializeSentryTelemetry();
    const second = telemetry.initializeSentryTelemetry();
    expect(first).toBe(second);
    release();
    await first;
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(sdk.init).toHaveBeenCalledWith(expect.objectContaining({
      sendDefaultPii: false,
      sendClientReports: false,
      autoSessionTracking: false,
      defaultIntegrations: [{ name: 'GlobalHandlers' }],
      traceLifecycle: 'static',
      tracesSampleRate: 0.2,
      replaysSessionSampleRate: 0.05,
      replaysOnErrorSampleRate: 1,
      tracePropagationTargets: ['localhost', 'https://test.convex.cloud'],
    }));
    expect(sdk.browserTracingIntegration).toHaveBeenCalledWith({ enableInp: false, linkPreviousTrace: 'off' });
    expect(sdk.replayOptions).toEqual({
      beforeErrorSampling: expect.any(Function),
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      block: [SENSITIVE_TELEMETRY_SELECTOR],
      ignore: [SENSITIVE_TELEMETRY_SELECTOR],
    });
    const error = new Error('test');
    telemetry.captureException(error);
    expect(sdk.captureException).toHaveBeenCalledWith(error, undefined);
    telemetry.closeSentryTelemetry();
    expect(replayStop).toHaveBeenCalledTimes(1);
    expect(clientOptions.enabled).toBe(false);
    expect(replayStop).toHaveBeenCalledWith({ flush: false });
    expect(flush).toHaveBeenCalledWith(2000);
    expect(scope.clearBreadcrumbs).toHaveBeenCalledTimes(2);
    telemetry.captureException(error);
    expect(sdk.captureException).toHaveBeenCalledTimes(1);
  });

  it('drops UI breadcrumbs and tagged error events originating in a marked region', async () => {
    const telemetry = await import('./sentryTelemetry');
    const markedRegion = {
      matches: vi.fn((selector) => selector === SENSITIVE_TELEMETRY_SELECTOR),
      closest: vi.fn((selector) => selector === SENSITIVE_TELEMETRY_SELECTOR ? markedRegion : null),
    };
    const target = { closest: vi.fn(() => markedRegion) };

    const pending = telemetry.initializeSentryTelemetry();
    release();
    await pending;

    const options = sdk.init.mock.calls[0][0];
    expect(options.beforeBreadcrumb({ category: 'ui.click' }, { event: { target } })).toBeNull();
    expect(options.beforeBreadcrumb({ category: 'ui.click' }, { event: { target: {} } })).toEqual({ category: 'ui.click' });
    expect(options.beforeBreadcrumb({ category: 'fetch' }, { event: { target } })).toEqual({ category: 'fetch' });
    const prepare = (event) => { options.integrations[0].preprocessEvent(event); return event; };
    expect(options.beforeSend(prepare({
      message: 'synthetic form error',
      tags: { [SENSITIVE_TELEMETRY_TAG]: SENSITIVE_TELEMETRY_TAG_VALUE },
    }))).toBeNull();
    expect(options.beforeSend(prepare({ message: 'synthetic background error', tags: {} })))
      .toEqual({ message: 'synthetic background error', tags: {} });

    const sensitiveError = new Error('synthetic contact error');
    telemetry.captureException(sensitiveError, { telemetrySource: target });
    expect(sdk.withScope).toHaveBeenCalledTimes(1);
    expect(scope.setTag).toHaveBeenCalledWith(SENSITIVE_TELEMETRY_TAG, SENSITIVE_TELEMETRY_TAG_VALUE);
    expect(sdk.captureException).toHaveBeenCalledWith(sensitiveError, undefined);

    const unrelatedError = new Error('synthetic unrelated error');
    telemetry.captureException(unrelatedError, { source: 'background-task' });
    expect(sdk.captureException).toHaveBeenCalledWith(unrelatedError, { source: 'background-task' });
  });

  it('drops breadcrumbs whose sensitive region is reachable only through a parent or currentTarget', async () => {
    const telemetry = await import('./sentryTelemetry');
    const pending = telemetry.initializeSentryTelemetry();
    release();
    await pending;
    const { beforeBreadcrumb } = sdk.init.mock.calls[0][0];
    const breadcrumb = { category: 'ui.click' };
    const region = { closest: (selector) => (selector === SENSITIVE_TELEMETRY_SELECTOR ? region : null) };
    const publicElement = { matches: () => false, closest: () => null };
    const detachedText = { nodeType: 3, parentElement: null, parentNode: null };
    const throwing = (...names) => Object.defineProperties({}, Object.fromEntries(
      names.map((name) => [name, { get() { throw new Error(`blocked ${name}`); } }]),
    ));

    // Text in a region, and an SVG descendant whose parentElement is unavailable.
    expect(beforeBreadcrumb(breadcrumb, { event: { target: { nodeType: 3, parentElement: region } } })).toBeNull();
    expect(beforeBreadcrumb(breadcrumb, { event: { target: { nodeType: 1, parentNode: region } } })).toBeNull();
    // Wrapped and direct hints both keep currentTarget.
    expect(beforeBreadcrumb(breadcrumb, { event: { target: detachedText, currentTarget: region } })).toBeNull();
    expect(beforeBreadcrumb(breadcrumb, { target: detachedText, currentTarget: region })).toBeNull();
    expect(beforeBreadcrumb(breadcrumb, { event: Object.assign(throwing('target'), { currentTarget: region }) })).toBeNull();
    expect(beforeBreadcrumb(breadcrumb, Object.assign(throwing('event'), { currentTarget: region }))).toBeNull();
    // Unresolvable and public sources neither throw nor drop.
    expect(beforeBreadcrumb(breadcrumb, throwing('event', 'target', 'currentTarget'))).toBe(breadcrumb);
    expect(beforeBreadcrumb(breadcrumb, { event: { target: detachedText, currentTarget: publicElement } })).toBe(breadcrumb);
    expect(beforeBreadcrumb(breadcrumb, undefined)).toBe(breadcrumb);
  });

  it('does not initialize if consent is revoked during the download, and can retry on consent', async () => {
    const telemetry = await import('./sentryTelemetry');
    const pending = telemetry.initializeSentryTelemetry();
    telemetry.closeSentryTelemetry();
    release();
    await pending;
    expect(sdk.init).not.toHaveBeenCalled();
    await telemetry.initializeSentryTelemetry();
    expect(sdk.init).toHaveBeenCalledTimes(1);
  });

  it('handles a failed SDK download without an unhandled rejection', async () => {
    vi.doMock('@sentry/react', () => { throw new Error('offline'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const telemetry = await import('./sentryTelemetry');
    await expect(telemetry.initializeSentryTelemetry()).resolves.toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith('Sentry telemetry could not be initialized', expect.any(Error));
  });

  it('keeps transport closed through pending teardown and reuses the integration on reaccept', async () => {
    const telemetry = await import('./sentryTelemetry');
    const pending = telemetry.initializeSentryTelemetry();
    release();
    await pending;
    const options = sdk.init.mock.calls[0][0];
    const transport = options.transport({});
    expect(sdk.getClient().getDsn()).toBe('synthetic-dsn');
    const envelope = ['synthetic'];
    await transport.send(envelope);
    expect(send).toHaveBeenCalledTimes(1);

    let finishResponse;
    send.mockImplementationOnce(() => new Promise((resolve) => { finishResponse = resolve; }));
    const oldResponse = transport.send(envelope);
    let finishStop;
    replayStop.mockImplementationOnce(() => new Promise((resolve) => { finishStop = resolve; }));
    const stopping = telemetry.closeSentryTelemetry();
    expect(sdk.getClient().getDsn()).toBeUndefined();
    const accepting = telemetry.initializeSentryTelemetry();
    const teardownError = { message: 'during teardown' };
    options.integrations[0].preprocessEvent(teardownError);
    await expect(transport.send(envelope)).resolves.toEqual({ statusCode: 0 });
    expect(send).toHaveBeenCalledTimes(2);
    expect(replayStart).toHaveBeenCalledTimes(1);
    finishStop();
    await stopping;
    await accepting;
    expect(clientOptions.enabled).toBe(true);
    expect(options.beforeSend(teardownError)).toBeNull();
    expect(sdk.getClient().getDsn()).toBe('synthetic-dsn');
    expect(sdk.init).toHaveBeenCalledTimes(1);
    expect(replayStart).toHaveBeenCalledTimes(2);
    expect(sdk.getClient().addIntegration).toHaveBeenCalledTimes(1);
    finishResponse({ statusCode: 200 });
    await expect(oldResponse).resolves.toEqual({ statusCode: 0 });
    await expect(transport.send(envelope)).resolves.toEqual({ statusCode: 200 });
    expect(send).toHaveBeenCalledTimes(3);
  });
});

it('rejects tracing from an earlier consent period and stops active transactions', async () => {
  const telemetry = await import('./sentryTelemetry');
  const pending = telemetry.initializeSentryTelemetry();
  release();
  await pending;
  const options = sdk.init.mock.calls[0][0];
  const hooks = {};
  options.integrations[0].setup({ on: (name, callback) => { hooks[name] = callback; } });
  const transaction = () => {
    const trace = { data: {} };
    trace.setAttribute = (key, value) => { trace.data[key] = value; };
    trace.end = vi.fn(() => hooks.spanEnd(trace));
    trace.isRecording = () => trace.end.mock.calls.length === 0;
    hooks.spanStart(trace);
    return trace;
  };
  const event = (trace, name) => ({ contexts: { trace: { data: { ...trace.data } } }, transaction: name });
  const old = transaction();
  const oldError = { message: 'queued error' };
  options.integrations[0].preprocessEvent(oldError);
  expect(options.beforeSend(oldError)).toEqual({ message: 'queued error', tags: {} });
  const queued = event(old, 'old');
  expect(options.beforeSendTransaction(queued)).toEqual({ contexts: { trace: { data: {} } }, transaction: 'old' });
  await telemetry.closeSentryTelemetry();
  expect(old.isRecording()).toBe(false);
  expect(old.end).toHaveBeenCalledOnce();
  expect(clientOptions).not.toHaveProperty('tracesSampleRate');
  expect(clientOptions.tracePropagationTargets).toEqual([]);
  expect(options.beforeBreadcrumb({ category: 'navigation' }, {})).toBeNull();
  const withdrawn = transaction();
  expect(withdrawn.isRecording()).toBe(false);
  await telemetry.initializeSentryTelemetry();
  expect(clientOptions.tracesSampleRate).toBe(0.2);
  expect(clientOptions.tracePropagationTargets).toEqual(['localhost', 'https://test.convex.cloud']);
  expect(options.beforeSendTransaction(queued)).toBeNull();
  expect(options.beforeSend(oldError)).toBeNull();
  const freshError = { message: 'fresh error' };
  options.integrations[0].preprocessEvent(freshError);
  expect(options.beforeSend(freshError)).toEqual({ message: 'fresh error', tags: {} });
  expect(options.beforeSendTransaction(event(withdrawn, 'withdrawn'))).toBeNull();
  const fresh = transaction();
  expect(options.beforeSendTransaction(event(fresh, 'fresh')))
    .toEqual({ contexts: { trace: { data: {} } }, transaction: 'fresh' });
});
