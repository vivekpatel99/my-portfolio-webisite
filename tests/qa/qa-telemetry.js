/** Send one exception through the app's own Sentry module. Needs the Vite dev server, which serves it by source path. */
export async function captureBrowserTelemetry(page, marker, { initialize = false, telemetrySourceSelector } = {}) {
  await page.evaluate(async ({ eventMarker, shouldInitialize, sourceSelector }) => {
    const telemetryUrl = performance.getEntriesByType('resource')
      .map((entry) => entry.name)
      .find((url) => url.includes('/src/lib/sentryTelemetry.js'));
    if (!telemetryUrl) throw new Error('The app did not load the Sentry telemetry module');
    const telemetry = await import(telemetryUrl);
    if (shouldInitialize) await telemetry.initializeSentryTelemetry();
    const telemetrySource = sourceSelector ? document.querySelector(sourceSelector) : undefined;
    if (sourceSelector && !telemetrySource) throw new Error('The marked telemetry source is missing');
    telemetry.captureException(new Error(eventMarker), telemetrySource ? { telemetrySource } : undefined);
  }, { eventMarker: marker, shouldInitialize: initialize, sourceSelector: telemetrySourceSelector });
}
