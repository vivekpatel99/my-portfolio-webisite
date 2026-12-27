// @vitest-environment node
import { once } from 'node:events';
import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { probePreview, runRegressionQa, selectedSuites, suites } from './run-regression-qa.js';

describe('regression suite groups', () => {
  it('defaults to all suites and preserves the order of repeated and grouped selections', () => {
    expect(selectedSuites([])).toEqual(suites);
    const selected = selectedSuites(['--suite', 'budget', '--suites', 'semantics, typography', '--suite', 'footer-targets']);
    expect(selected.map(suite => suite.name)).toEqual(['budget', 'semantics', 'typography', 'footer-targets']);
  });

  it.each([
    ['--suites'], ['--suite', ''], ['--typo', 'budget'], ['--suites', 'budget,'],
    ['--suites', 'budget,unknown'], ['--suites', 'budget,budget'],
    ['--suites', 'budget:1/2'], ['--suites', 'consent-layout:3/2'], ['--suites', 'consent-layout:1/2:extra'],
  ])('rejects invalid input before starting a preview (%s %s)', async (...args) => {
    const startPreview = vi.fn();
    await expect(runRegressionQa(args, { startPreview })).rejects.toThrow(/Unknown|Missing|Duplicate|Invalid/);
    expect(startPreview).not.toHaveBeenCalled();
  });

  it('shares one preview, scopes sharding to consent and fails the group after running every suite', async () => {
    const close = vi.fn();
    const startPreview = vi.fn().mockResolvedValue({ close });
    const runSuite = vi.fn().mockRejectedValueOnce(new Error('consent failed')).mockResolvedValue(undefined);
    await expect(runRegressionQa(['--suites', 'consent-layout:2/2,entry-bundle'], { startPreview, runSuite }))
      .rejects.toThrow('consent failed');
    expect(startPreview).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    const url = process.env.QA_PREVIEW_URL || 'http://127.0.0.1:3000';
    const safe = {
      QA_PREVIEW_URL: url, QA_PROD_URL: url, QA_LOCAL_ONLY: '1', QA_LIVE_CONTACT_SUBMIT: '0', QA_ARTIFACT_SAFE_MODE: '1',
    };
    expect(runSuite.mock.calls).toEqual([
      [['run', 'qa:consent-layout', '--', '--shard=2/2'], { ...safe, QA_CONSENT_BASE_URL: url }],
      [['run', 'qa:entry-bundle'], { ...safe, QA_ENTRY_BASE_URL: url }],
    ]);
  });
});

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
