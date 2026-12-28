import { createServer } from 'node:http';
import { drainActiveRouteHandlers, expect, test } from './qa-test.js';
import { guardLocalNavigation } from './qa-navigation-guard.js';

test('local-only mode recovers a single loopback GET connection reset', async ({ page }, testInfo) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  let attempts = 0;
  const server = createServer((request, response) => {
    if (request.url !== '/') {
      response.writeHead(204);
      response.end();
      return;
    }
    attempts += 1;
    if (attempts === 1) return request.socket.destroy();
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<p>Recovered loopback response</p>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { timeout: 5000 });
    await expect(page.getByText('Recovered loopback response')).toBeVisible();
    expect(attempts).toBe(2);
  } finally {
    await testInfo.attach('transport-attempts', { body: JSON.stringify({ method: 'GET', attempts }), contentType: 'application/json' });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

for (const [method, expectedAttempts] of [['GET', 2], ['POST', 1]]) {
  test(`local-only mode propagates a permanent ${method} reset after ${expectedAttempts} attempts`, async ({ page }, testInfo) => {
    test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
    let attempts = 0;
    let guardError;
    const server = createServer((request, response) => {
      if (request.url === '/reset') {
        attempts += 1;
        return request.socket.destroy();
      }
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end('<p>Loopback test origin</p>');
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    await page.route(`${origin}/reset`, async (route) => {
      try {
        await guardLocalNavigation(route);
      } catch (error) {
        guardError = error;
        await route.abort('connectionreset');
      }
    });
    try {
      await page.goto(origin);
      const result = await page.evaluate(async ({ method }) => {
        try {
          await fetch('/reset', { method });
          return 'unexpected response';
        } catch {
          return 'request failed';
        }
      }, { method });
      expect(result).toBe('request failed');
      expect(guardError).toBeInstanceOf(Error);
      expect(guardError.message).toMatch(/socket hang up|ECONNRESET/i);
      expect(attempts).toBe(expectedAttempts);
    } finally {
      await testInfo.attach('transport-attempts', { body: JSON.stringify({ method, attempts, error: guardError?.message }), contentType: 'application/json' });
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
}

test('local-only mode stops an external redirect before a browser request', async ({ page }) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  const server = createServer((_request, response) => {
    response.writeHead(302, { location: 'https://external.invalid/qa-redirect-sentinel' });
    response.end();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const externalRequests = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://external.invalid/')) externalRequests.push(request.url());
  });
  try {
    await expect(page.goto(`http://127.0.0.1:${server.address().port}/`)).rejects.toThrow();
    expect(externalRequests).toEqual([]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local-only mode blocks external subresources, fetches, and beacons in the browser', async ({ page }) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  const server = createServer((request, response) => {
    if (request.url === '/qa-local-redirect-image') {
      response.writeHead(302, { location: 'https://external.invalid/qa-redirected-image-sentinel' });
      response.end();
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end([
      '<img src="https://external.invalid/qa-image-sentinel" alt="">',
      '<img src="/qa-local-redirect-image" alt="">',
    ].join(''));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const redirectURL = `http://127.0.0.1:${server.address().port}/qa-local-redirect-image`;
  const externalRequests = [];
  const blockedRequests = [];
  page.on('request', (request) => {
    if (request.url().startsWith('https://external.invalid/')) externalRequests.push(request.url());
  });
  page.on('requestfailed', (request) => {
    if (request.url().startsWith('https://external.invalid/') || request.url() === redirectURL) {
      blockedRequests.push({
        url: request.url(),
        errorText: request.failure()?.errorText,
      });
    }
  });
  try {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => {
      void fetch('https://external.invalid/qa-fetch-sentinel', { mode: 'no-cors' }).catch(() => {});
      navigator.sendBeacon('https://external.invalid/qa-beacon-sentinel', 'qa-sentinel');
    });
    await expect.poll(() => blockedRequests.map(({ url }) => url).sort()).toEqual([
      redirectURL,
      'https://external.invalid/qa-beacon-sentinel',
      'https://external.invalid/qa-fetch-sentinel',
      'https://external.invalid/qa-image-sentinel',
    ]);
    expect(externalRequests.sort()).toEqual([
      'https://external.invalid/qa-beacon-sentinel',
      'https://external.invalid/qa-fetch-sentinel',
      'https://external.invalid/qa-image-sentinel',
    ]);
    expect(externalRequests).not.toContain('https://external.invalid/qa-redirected-image-sentinel');
    for (const { errorText } of blockedRequests) {
      expect(errorText).toMatch(/ERR_BLOCKED_BY_CLIENT|blockedbyclient/i);
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local-only mode closes non-allowlisted WebSockets before transport', async ({ page }) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  let upgradeRequests = 0;
  const server = createServer();
  server.on('upgrade', (_request, socket) => {
    upgradeRequests += 1;
    socket.destroy();
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP address for the WebSocket sentinel');
  try {
    const result = await page.evaluate(async (port) => new Promise((resolve) => {
      // localhost. resolves to loopback but is intentionally outside the strict hostname allowlist.
      const socket = new WebSocket(`ws://localhost.:${port}/qa-websocket-sentinel`);
      socket.addEventListener('close', (event) => resolve({ code: event.code, reason: event.reason }));
      socket.addEventListener('error', () => {});
    }), address.port);
    expect(result).toEqual({
      code: 1008,
      reason: 'QA_LOCAL_ONLY permits loopback WebSockets only',
    });
    expect(upgradeRequests).toBe(0);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local-only mode drains an in-flight loopback subresource before cleanup finishes', async ({ browser }) => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  let releaseResponse;
  let requestStarted;
  let responseFinished = false;
  let pendingTimer;
  const released = new Promise((resolve) => { releaseResponse = resolve; });
  const started = new Promise((resolve) => { requestStarted = resolve; });
  const server = createServer(async (request, response) => {
    if (request.url === '/qa-slow-subresource') {
      requestStarted();
      await released;
      response.writeHead(200, { 'content-type': 'image/svg+xml' });
      response.end('<svg xmlns="http://www.w3.org/2000/svg"/>', () => { responseFinished = true; });
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html' });
    response.end('<img src="/qa-slow-subresource" alt="">');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const activeHandlers = new Set();
  try {
    await context.route('**/*', async (route) => {
      const task = guardLocalNavigation(route);
      activeHandlers.add(task);
      try {
        await task;
      } finally {
        activeHandlers.delete(task);
      }
    });
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`, { waitUntil: 'commit' });
    await started;

    let drained = false;
    const drain = drainActiveRouteHandlers(activeHandlers, 5_000).then(() => { drained = true; });
    await new Promise((resolve) => { pendingTimer = setTimeout(resolve, 100); });
    expect(drained).toBe(false);
    expect(responseFinished).toBe(false);
    expect(activeHandlers.size).toBeGreaterThan(0);

    releaseResponse();
    await drain;
    expect(responseFinished).toBe(true);
    expect(activeHandlers.size).toBe(0);
  } finally {
    clearTimeout(pendingTimer);
    releaseResponse();
    await context.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('local-only cleanup stops waiting for a stalled route handler at its timeout', async () => {
  test.skip(process.env.QA_LOCAL_ONLY !== '1', 'The navigation guard is an explicit local-only control.');
  const stalled = new Set([new Promise(() => {})]);
  const startedAt = performance.now();
  await drainActiveRouteHandlers(stalled, 50);
  const elapsed = performance.now() - startedAt;
  expect(elapsed).toBeGreaterThanOrEqual(30);
  expect(elapsed).toBeLessThan(200);
  expect(stalled.size).toBe(1);
});
