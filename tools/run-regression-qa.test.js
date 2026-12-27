// @vitest-environment node
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, expect, it } from 'vitest';
import { probePreview } from './run-regression-qa.js';

describe('regression preview selection', () => {
  it('refuses nonlocal URLs before connecting', async () => {
    await expect(probePreview('http://example.invalid', 'current')).rejects.toThrow(/loopback/);
  });

  it('only reuses a local server that returns the current production HTML', async () => {
    const server = createServer((request, response) => {
      if (request.url === '/redirect') response.writeHead(302, { Location: '/' });
      if (request.url === '/missing') response.writeHead(404);
      response.end(request.url === '/stale' ? 'old' : 'current');
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = `http://127.0.0.1:${server.address().port}`;
    try {
      await expect(probePreview(url, 'current')).resolves.toBe(true);
      for (const path of ['/redirect', '/missing', '/stale']) {
        await expect(probePreview(url + path, 'current')).rejects.toThrow(/does not match/);
      }
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
