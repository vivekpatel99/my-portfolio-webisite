import * as real from '../../../../node_modules/@sentry/react/build/esm/index.js';
export * from '../../../../node_modules/@sentry/react/build/esm/index.js';

await new Promise((resolve) => { window.qa.releaseSdk = resolve; });

const fixtureOptions = (options) => ({
  ...options,
  useCompression: window.qa.compression === true,
  minReplayDuration: 0,
  flushMinDelay: 2000,
  flushMaxDelay: 5000,
  beforeAddRecordingEvent(event) {
    window.qa.recordingEvents.push(event);
    return event;
  },
});

export function replayIntegration(options) {
  window.qa.replay = real.replayIntegration(fixtureOptions(options));
  return window.qa.replay;
}

export function makeFetchTransport() {
  const send = (envelope) => {
    window.qa.envelopes.push(envelope);
    if (window.qa.holdSends && envelope[1].some(([header]) => header.type === 'replay_event')) {
      return new Promise((resolve, reject) => {
        window.qa.sendsPending.push(() => window.qa.rejectHeldSend
          ? reject(new Error('synthetic network failure'))
          : resolve({ statusCode: 200 }));
      });
    }
    const isError = envelope[1].some(([header]) => header.type === 'event');
    if (isError && window.qa.holdErrorResponse) {
      return new Promise((resolve) => { window.qa.releaseErrorResponse = () => resolve({ statusCode: 200 }); });
    }
    return Promise.resolve({ statusCode: isError ? window.qa.errorStatus ?? 200 : 200 });
  };
  send.__sentry__baseTransport__ = true;
  return {
    send,
    flush: () => Promise.resolve(true),
  };
}

export function init(options) {
  window.qa.sdkVersion = real.SDK_VERSION;
  window.qa.sdk = real;
  window.qa.initCount = (window.qa.initCount ?? 0) + 1;
  real.init({
    ...options,
    replaysSessionSampleRate: window.qa.mode === 'session' ? 1 : 0,
    replaysOnErrorSampleRate: 1,
    tracesSampleRate: window.qa.tracing ? 1 : 0,
    transport: options.transport ?? makeFetchTransport,
  });
  window.qa.client = real.getClient();
  if (window.qa.withdrawDuringInit) window.qa.telemetry.closeSentryTelemetry();
}
