import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { createConvexTransportMock } from './qa-convex-transport-mock.js';
import { expect, test } from './qa-test.js';

const convexMutationRequests = [];
const telemetryRequestBodies = [];
const fakeSentryHost = 'telemetry.invalid';

// Match Sentry's transport only; the dev server also serves /src/lib/sentryTelemetry.js.
const isTelemetryRequest = (request) => {
  const { hostname, pathname } = new URL(request.url());
  return hostname === fakeSentryHost || /(?:^|\.)sentry\.io$/i.test(hostname)
    || /\/api\/\d+\/(?:envelope|store)\/?$/.test(pathname);
};

const parseFrame = (payload) => {
  try {
    return JSON.parse(String(payload));
  } catch {
    return null;
  }
};

function recordTransportedMutations(page) {
  page.on('websocket', (webSocket) => webSocket.on('framesent', ({ payload }) => {
    const parsed = parseFrame(payload);
    if (parsed?.type === 'Mutation') convexMutationRequests.push(parsed);
  }));
}

async function captureBrowserTelemetry(page, marker, { initialize = false, telemetrySourceSelector } = {}) {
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

test.beforeEach(async ({ page }) => {
  convexMutationRequests.length = 0;
  telemetryRequestBodies.length = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().includes('/api/mutation')) {
      convexMutationRequests.push(request.url());
    }
    if (isTelemetryRequest(request)) {
      telemetryRequestBodies.push(request.postData() ?? '');
    }
  });
  recordTransportedMutations(page);
  // Local QA closes external sockets before any frame is sent, which would hide a
  // mutation. Let the in-memory transport accept Convex sockets and record it instead.
  const transport = createConvexTransportMock();
  transport.state.mutations = convexMutationRequests;
  await page.routeWebSocket(/^wss:\/\/[^/]+\.convex\.cloud\//, (webSocket) => transport.connect(webSocket));

  await page.goto('/contact');
  await expect(page.getByLabel('Full Name *')).toBeVisible();
});

test('renders contact form without submitting a lead', async ({ page }) => {
  await expect(page.getByLabel('Email Address *')).toBeVisible();
  await expect(page.getByLabel('Budget Range')).toBeVisible();
  await expect(page.getByLabel('Project Description *')).toBeVisible();
  await expect(page.getByRole('button', { name: /Send project request/i })).toBeVisible();
  expect(convexMutationRequests).toEqual([]);
});

test('mutation detection records mocked and transported WebSocket mutations', async ({ page }) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The controlled mutations are sent only in local QA.');
  let upgradedSocket;
  const server = createServer();
  server.on('upgrade', (request, socket) => {
    upgradedSocket = socket;
    const accept = createHash('sha1')
      .update(`${request.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.on('error', () => {});
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const sendMutation = (target, url, message) => target.evaluate(({ socketUrl, body }) => new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ type: 'Connect' }));
      socket.send(JSON.stringify(body));
      resolve();
    });
    socket.addEventListener('error', () => reject(new Error(`WebSocket failed: ${socketUrl}`)));
  }), { socketUrl: url, body: message });
  const mocked = { type: 'Mutation', requestId: 1, udfPath: 'qa:mocked', args: [] };
  const transported = { type: 'Mutation', requestId: 2, udfPath: 'qa:transported', args: [] };
  try {
    await sendMutation(page, 'wss://qa-mutation-detection.convex.cloud/api/sync', mocked);
    await expect.poll(() => convexMutationRequests).toEqual([mocked]);
    // Chromium denies loopback sockets to a document the local guard fulfilled, so use a blank page.
    const blankPage = await page.context().newPage();
    recordTransportedMutations(blankPage);
    await sendMutation(blankPage, `ws://127.0.0.1:${server.address().port}/api/sync`, transported);
    await expect.poll(() => convexMutationRequests).toEqual([mocked, transported]);
  } finally {
    // closeAllConnections() does not cover upgraded sockets.
    upgradedSocket?.destroy();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('marks the form as a sensitive telemetry region without submitting a lead', async ({ page }) => {
  await expect(page.locator('form[data-sensitive-telemetry]')).toHaveCount(1);
  await expect(page.locator('form[data-sensitive-telemetry]').getByLabel('Email Address *')).toBeVisible();
  expect(convexMutationRequests).toEqual([]);
});

test('keeps synthetic contact values out of telemetry during client-side validation', async ({ page }) => {
  const sentinelName = 'SENTRY_SENTINEL_NAME';
  const sentinelEmail = 'sentry-sentinel@example.invalid';
  const sentinelDescription = 'SENTRY_SENTINEL_FREE_TEXT';

  await page.getByLabel('Full Name *').fill(sentinelName);
  await page.getByLabel('Email Address *').fill(sentinelEmail);
  await page.getByLabel('Project Description *').fill(sentinelDescription);
  await page.getByLabel('Email Address *').fill('not-an-email-SENTRY_SENTINEL');
  await page.getByRole('button', { name: /Send project request/i }).click();

  await expect(page.getByText('Invalid email address.').first()).toBeVisible();
  expect(convexMutationRequests).toEqual([]);
  expect(telemetryRequestBodies).toEqual([]);
});

test('fake Sentry transport delivers allowed errors, blocks marked errors, and stays silent after revocation', async ({ page }) => {
  test.skip(process.env.QA_FAKE_SENTRY !== '1', 'requires the local fake-Sentry QA server mode');

  const envelopeBodies = [];
  const allowedMarker = 'QA_ALLOWED_TELEMETRY_EVENT';
  const sensitiveMarker = 'QA_SENSITIVE_TELEMETRY_EVENT';
  const revokedMarker = 'QA_REVOKED_TELEMETRY_EVENT';
  const sentinelName = 'SENTRY_SENTINEL_NAME';
  const sentinelEmail = 'sentry-sentinel@example.invalid';
  const sentinelDescription = 'SENTRY_SENTINEL_FREE_TEXT';

  await page.route(`https://${fakeSentryHost}/**`, async (route) => {
    envelopeBodies.push(route.request().postData() ?? '');
    await route.fulfill({ status: 200, contentType: 'text/plain', body: '' });
  });
  await page.evaluate(() => {
    localStorage.setItem('cookie_consent_preferences', JSON.stringify({ necessary: true, analytics: true }));
  });
  await page.reload();
  await expect(page.getByLabel('Full Name *')).toBeVisible();

  await captureBrowserTelemetry(page, allowedMarker, { initialize: true });
  await expect.poll(() => envelopeBodies.join('\n')).toContain(allowedMarker);

  await page.getByLabel('Full Name *').fill(sentinelName);
  await page.getByLabel('Email Address *').fill(sentinelEmail);
  await page.getByLabel('Project Description *').fill(sentinelDescription);
  await page.getByLabel('Email Address *').fill('not-an-email-SENTRY_SENTINEL');
  await page.getByRole('button', { name: /Send project request/i }).click();
  await expect(page.locator('#email-error')).toBeVisible();
  await page.getByLabel('Email Address *').fill(sentinelEmail);
  await captureBrowserTelemetry(page, sensitiveMarker, {
    telemetrySourceSelector: 'form[data-sensitive-telemetry]',
  });
  await page.waitForTimeout(500);

  expect(envelopeBodies.length).toBeGreaterThan(0);
  for (const secret of [sensitiveMarker, sentinelName, sentinelEmail, sentinelDescription, 'SENTRY_SENTINEL']) {
    expect(envelopeBodies.join('\n')).not.toContain(secret);
  }
  expect(convexMutationRequests).toEqual([]);

  await page.evaluate(() => {
    localStorage.setItem('cookie_consent_preferences', JSON.stringify({ necessary: true, analytics: false }));
    window.dispatchEvent(new StorageEvent('storage', { key: 'cookie_consent_preferences' }));
  });
  await page.waitForTimeout(200);
  const envelopeCountAfterRevocation = envelopeBodies.length;
  await captureBrowserTelemetry(page, revokedMarker);
  await page.waitForTimeout(500);

  expect(envelopeBodies).toHaveLength(envelopeCountAfterRevocation);
  expect(envelopeBodies.join('\n')).not.toContain(revokedMarker);
  expect(convexMutationRequests).toEqual([]);
});

test('empty submit shows custom missing-fields validation without Convex mutation', async ({ page }) => {
  await page.getByRole('button', { name: /Send project request/i }).click();
  await expect(page.getByText('Uh oh! Missing fields.').first()).toBeVisible();
  await expect(page.locator('#name')).toBeFocused();
  expect(convexMutationRequests).toEqual([]);
});

test('missing-fields toast has an opaque surface and a named close control', async ({ page }, testInfo) => {
  await page.getByRole('button', { name: /Send project request/i }).click();
  const toast = page.locator('li[data-state="open"]');
  await expect(toast).toContainText('Uh oh! Missing fields.');

  // A transparent surface lets page text show through the message on mobile.
  const surfaceAlpha = await toast.evaluate((element) => {
    const channels = getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
    return channels[3] ?? 1;
  });
  expect(surfaceAlpha).toBe(1);

  const description = toast.getByText('Name is required.', { exact: true });
  const { toastLayer, foreignLayersAbove, contrast } = await description.evaluate((element) => {
    const item = element.closest('li');
    const box = element.getBoundingClientRect();
    const stack = document.elementsFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    const toastIndex = stack.indexOf(item);
    const rgb = (value) => value.match(/[\d.]+/g).slice(0, 3).map(Number);
    const luminance = (channels) => channels
      .map((channel) => channel / 255)
      .map((channel) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4))
      .reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index], 0);
    const surface = rgb(getComputedStyle(item).backgroundColor);
    // The description is rendered at reduced opacity, so blend it over the surface first.
    const alpha = Number(getComputedStyle(element).opacity);
    const text = rgb(getComputedStyle(element).color)
      .map((channel, index) => channel * alpha + surface[index] * (1 - alpha));
    const [lighter, darker] = [luminance(text), luminance(surface)].sort((a, b) => b - a);
    return {
      toastLayer: toastIndex,
      foreignLayersAbove: stack.slice(0, Math.max(toastIndex, 0)).filter((node) => !item.contains(node)).length,
      contrast: (lighter + 0.05) / (darker + 0.05),
    };
  });
  // Anything painted above the surface at the message must belong to the toast itself.
  expect(toastLayer).toBeGreaterThanOrEqual(0);
  expect(foreignLayersAbove).toBe(0);
  expect(contrast).toBeGreaterThanOrEqual(4.5);

  const close = toast.getByRole('button', { name: 'Dismiss notification', exact: true });
  await expect(close).toHaveCount(1);
  // Without hover there is no way to reveal a hover-only control, so touch keeps it visible.
  const touchProject = Boolean(testInfo.project.use.hasTouch);
  const coarsePointer = await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches);
  expect(coarsePointer).toBe(touchProject);
  if (!touchProject) await page.mouse.move(0, 0);
  await expect(close).toHaveCSS('opacity', touchProject ? '1' : '0');
  expect(convexMutationRequests).toEqual([]);
});

test('whitespace-only required fields are rejected before Convex mutation', async ({ page }) => {
  await page.getByLabel('Full Name *').fill('   ');
  await page.getByLabel('Email Address *').fill('   ');
  await page.getByLabel('Project Description *').fill('   ');
  await page.getByRole('button', { name: /Send project request/i }).click();
  await expect(page.getByText('Uh oh! Missing fields.').first()).toBeVisible();
  await expect(page.getByText('Request received')).toBeHidden();
  expect(convexMutationRequests).toEqual([]);
});

test('invalid email is rejected before Convex mutation', async ({ page }) => {
  await page.getByLabel('Full Name *').fill('QA Invalid Email');
  await page.getByLabel('Email Address *').fill('not-an-email');
  await page.getByLabel('Project Description *').fill('This should never reach Convex.');
  await page.getByRole('button', { name: /Send project request/i }).click();
  await expect(page.getByText('Invalid email address.').first()).toBeVisible();
  await expect(page.locator('#email')).toBeFocused();
  await expect(page.locator('#name')).toHaveValue('QA Invalid Email');
  await expect(page.locator('#email')).toHaveValue('not-an-email');
  await expect(page.locator('#description')).toHaveValue('This should never reach Convex.');
  expect(convexMutationRequests).toEqual([]);
});
