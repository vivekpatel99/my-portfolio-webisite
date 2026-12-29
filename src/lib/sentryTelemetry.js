import {
  SENSITIVE_TELEMETRY_SELECTOR,
  SENSITIVE_TELEMETRY_TAG,
  SENSITIVE_TELEMETRY_TAG_VALUE,
  hasSensitiveTelemetrySource,
  shouldDropSensitiveTelemetry,
  shouldDropSensitiveUiBreadcrumb,
} from './sensitiveTelemetry';

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN?.trim();

let initialized = false;
let requested = false;
let Sentry;
let loading;
let replay;
let client;
let closing;
let traceSampleRate;
let tracePropagationTargets;
let consentEpoch = 0;
const consentEpochTag = 'telemetry.consent_epoch';
const activeTransactions = new Set();
const pendingReplayWork = new Set();
const promotionTimers = new Set();

function filterConsentEvent(event) {
  if (!initialized || !requested || event.tags?.[consentEpochTag] !== consentEpoch) return null;
  const { [consentEpochTag]: _epoch, ...tags } = event.tags;
  return { ...event, tags };
}

function trackReplayWork(pending) {
  pendingReplayWork.add(pending);
  const finished = () => pendingReplayWork.delete(pending);
  void pending.then(finished, finished);
  return pending;
}

// Replay 11.29 starts synchronously on installation. Install only after init
// returns with consent, then reuse the same recorder and its sampling policy.
function startReplay() {
  if (replay._replay) {
    replay._replay.initializeSampling();
    return;
  }
  client.addIntegration(replay);
  const recorder = replay._replay;
  const initializeSampling = recorder.initializeSampling.bind(recorder);
  recorder.initializeSampling = (...args) => {
    // An expired session resamples after awaiting its internal stop.
    if (initialized && requested) initializeSampling(...args);
  };

  // Buffer promotion resumes recording after awaiting a send, even when
  // stop() ran during that await and already removed the recorder.
  const startRecording = recorder.startRecording.bind(recorder);
  recorder.startRecording = () => {
    if (initialized && requested && recorder.isEnabled()) startRecording();
  };

  const stop = recorder.stop.bind(recorder);
  recorder.stop = (options) => {
    const buffer = recorder.eventBuffer;
    const pendingFlush = recorder._flushLock;
    if (buffer && (pendingFlush || buffer.ensureWorkerIsLoaded)) {
      // Detach before stop clears the session. A pending worker finish or
      // startup must settle before termination, even for SDK-initiated stops.
      recorder.eventBuffer = null;
      const stopping = stop({ ...options, forceFlush: false });
      trackReplayWork(Promise.allSettled([stopping, pendingFlush, buffer.ensureWorkerIsLoaded?.()])
        .then(() => buffer.destroy()));
      // Event insertion can itself await stop inside the active flush.
      return stopping;
    }
    return trackReplayWork(stop(options));
  };

  const flush = replay.flush.bind(replay);
  replay.flush = (options) => {
    // The public flush API starts a stopped recorder unless guarded.
    if (!initialized || !requested || !replay.getReplayId()) return Promise.resolve();
    return trackReplayWork(flush(options));
  };
}

export function initializeSentryTelemetry() {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  if (!SENTRY_DSN || SENTRY_DSN === 'your-sentry-dsn-here') {
    console.warn('Sentry DSN not configured, telemetry disabled');
    return;
  }

  requested = true;
  if (initialized) return;
  if (loading) return loading;

  loading = Promise.all([
    import('@sentry/react'),
    import('@/lib/convexClient'),
  ]).then(async ([sdk, { convexDeploymentOrigin }]) => {
    Sentry = sdk;
    await closing;
    if (!requested || initialized) return;

    if (client) {
      client.getOptions().tracesSampleRate = traceSampleRate;
      client.getOptions().tracePropagationTargets.push(...tracePropagationTargets);
      client.getOptions().enabled = true;
      initialized = true;
      startReplay();
      return;
    }

    tracePropagationTargets = ['localhost'];
    if (convexDeploymentOrigin) {
      tracePropagationTargets.push(convexDeploymentOrigin);
    }

    replay = Sentry.replayIntegration({
      // Own the promotion timer so an old error cannot flush a new replay.
      beforeErrorSampling(event) {
        const epoch = consentEpoch;
        const replayId = replay.getReplayId();
        if (!initialized || !requested || event.tags?.replayId !== replayId) return false;
        const timer = setTimeout(() => {
          promotionTimers.delete(timer);
          if (initialized && requested && epoch === consentEpoch && replay.getReplayId() === replayId) {
            void replay.flush();
          }
        });
        promotionTimers.add(timer);
        return false;
      },
      maskAllText: true,
      maskAllInputs: true,
      blockAllMedia: true,
      block: [SENSITIVE_TELEMETRY_SELECTOR],
      ignore: [SENSITIVE_TELEMETRY_SELECTOR],
    });

    Sentry.init({
      dsn: SENTRY_DSN,
      // v11 moved automatic session tracking to a default integration.
      defaultIntegrations: Sentry.getDefaultIntegrations({}).filter(({ name }) => name !== 'BrowserSession'),
      transport: (options) => {
        const transport = Sentry.makeFetchTransport(options);
        // Preserve SDK transport annotations used for error-response validation.
        const send = Object.assign((envelope) => {
          if (!initialized) return Promise.resolve({ statusCode: 0 });
          const epoch = consentEpoch;
          // Only a successful response from this consent period may promote Replay.
          return transport.send(envelope).then((response) => (
            initialized && requested && epoch === consentEpoch ? response : { statusCode: 0 }
          ));
        }, transport.send);
        return {
          ...transport,
          // Replay sends directly, even when the core client is disabled.
          send,
        };
      },
      integrations: [
        {
          name: 'ConsentTelemetry',
          preprocessEvent(event) {
            if (!event.type) {
              event.tags = { ...event.tags, [consentEpochTag]: initialized && requested ? consentEpoch : -1 };
            }
          },
          setup(telemetryClient) {
            telemetryClient.on('spanStart', (span) => {
              if (Sentry.getRootSpan(span) !== span || !span.isRecording()) return;
              span.setAttribute(consentEpochTag, requested ? consentEpoch : -1);
              if (requested) activeTransactions.add(span);
              else span.end();
            });
            telemetryClient.on('spanEnd', (span) => activeTransactions.delete(span));
          },
        },
        // Standalone INP spans bypass the transaction filter. Do not link
        // new navigations to a trace from an earlier consent period.
        Sentry.browserTracingIntegration({ enableInp: false, linkPreviousTrace: 'off' }),
      ],
      beforeBreadcrumb: (breadcrumb, hint) => (
        !initialized || !requested || shouldDropSensitiveUiBreadcrumb(breadcrumb, hint) ? null : breadcrumb
      ),
      beforeSend: (event) => (
        shouldDropSensitiveTelemetry(event) ? null : filterConsentEvent(event)
      ),
      // v11's default streaming lifecycle bypasses beforeSendTransaction.
      traceLifecycle: 'static',
      beforeSendTransaction(event) {
        const data = event.contexts?.trace?.data;
        if (!initialized || !requested || data?.[consentEpochTag] !== consentEpoch) return null;
        const { [consentEpochTag]: _epoch, ...attributes } = data;
        const { contexts } = event;
        return { ...event, contexts: { ...contexts, trace: { ...contexts.trace, data: attributes } } };
      },
      tracesSampleRate: 0.2,
      tracePropagationTargets: [...tracePropagationTargets],
      replaysSessionSampleRate: 0.05,
      replaysOnErrorSampleRate: 1.0,
      sendDefaultPii: false,
      sendClientReports: false,
      autoSessionTracking: false,
    });

    client = Sentry.getClient();
    traceSampleRate = client.getOptions().tracesSampleRate;
    const getDsn = client.getDsn.bind(client);
    // Replay may finish after its session is cleared; no DSN skips request preparation.
    client.getDsn = () => initialized ? getDsn() : undefined;
    if (requested) {
      initialized = true;
      startReplay();
    } else {
      closeSentryTelemetry();
    }
  }).catch((error) => {
    console.warn('Sentry telemetry could not be initialized', error);
  }).finally(() => {
    loading = undefined;
  });
  return loading;
}

export function closeSentryTelemetry() {
  requested = false;
  initialized = false;
  consentEpoch += 1;
  for (const timer of promotionTimers) clearTimeout(timer);
  promotionTimers.clear();
  if (!client || closing) return closing;

  client.getOptions().enabled = false;
  delete client.getOptions().tracesSampleRate;
  // Fetch and XHR instrumentation retain a reference to this array.
  client.getOptions().tracePropagationTargets.length = 0;
  for (const transaction of activeTransactions) transaction.end();
  activeTransactions.clear();
  Sentry.getIsolationScope().clearBreadcrumbs();
  Sentry.getCurrentScope().clearBreadcrumbs();
  // close() permanently detaches v11 browser listeners. Drain the disabled
  // client instead, keeping its single set of integrations for reaccept.
  closing = Promise.allSettled([replay.stop({ flush: false }), ...pendingReplayWork, client.flush(2000)])
    .then((results) => {
      const failure = results.find((result) => result.status === 'rejected');
      if (failure) console.warn('Sentry telemetry could not be stopped', failure.reason);
    })
    .finally(() => { closing = undefined; });
  return closing;
}

export function captureException(error, context) {
  if (!initialized) {
    if (process.env.NODE_ENV !== 'production') {
      console.error('Sentry not initialized:', error, context);
    }
    return;
  }

  if (hasSensitiveTelemetrySource(context)) {
    const { telemetrySource: _telemetrySource, ...safeContext } = context;
    Sentry.withScope((scope) => {
      scope.setTag(SENSITIVE_TELEMETRY_TAG, SENSITIVE_TELEMETRY_TAG_VALUE);
      Sentry.captureException(error, Object.keys(safeContext).length ? safeContext : undefined);
    });
    return;
  }

  Sentry.captureException(error, context);
}
