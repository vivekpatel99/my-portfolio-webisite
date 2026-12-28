// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('./check-ci-results.js', import.meta.url));
const successfulJobs = {
  changes: { result: 'success' },
  'secret-scan': { result: 'success' },
  lint: { result: 'success' },
  'unit-tests': { result: 'success' },
  'production-build': { result: 'success' },
  'passive-qa': { result: 'success' },
  'contact-qa': { result: 'success' },
  'motion-qa': { result: 'success' },
  'telemetry-qa': { result: 'success' },
  'apache-service-qa': { result: 'success' },
  'regression-qa': { result: 'success' },
};
const docsSkippedJobs = {
  changes: { result: 'success' },
  'secret-scan': { result: 'success' },
  lint: { result: 'skipped' },
  'unit-tests': { result: 'skipped' },
  'production-build': { result: 'skipped' },
  'passive-qa': { result: 'skipped' },
  'contact-qa': { result: 'skipped' },
  'motion-qa': { result: 'skipped' },
  'telemetry-qa': { result: 'skipped' },
  'apache-service-qa': { result: 'skipped' },
  'regression-qa': { result: 'skipped' },
};
const runGate = (results, extraEnv = {}) => spawnSync(process.execPath, [script], {
  env: { ...process.env, CI_JOB_RESULTS: results, CI_SKIPPED_BY_CHANGES: 'false', ...extraEnv },
  encoding: 'utf8',
});

describe('required CI result gate', () => {
  it('passes only when every required suite and the production build succeeded', () => {
    const gate = runGate(JSON.stringify(successfulJobs));
    expect(gate.status).toBe(0);
    expect(gate.stdout).toContain('All required CI jobs succeeded');
  });

  it('passes docs-only PRs when changes authorizes skipping code jobs and secret-scan succeeds', () => {
    const gate = runGate(JSON.stringify(docsSkippedJobs), { CI_SKIPPED_BY_CHANGES: 'true' });
    expect(gate.status).toBe(0);
    expect(gate.stdout).toContain('Docs-only PR verified');
  });

  it('still rejects skipped secret-scan or failed changes during docs-only skip mode', () => {
    expect(runGate(JSON.stringify({ ...docsSkippedJobs, 'secret-scan': { result: 'skipped' } }), {
      CI_SKIPPED_BY_CHANGES: 'true',
    }).status).toBe(1);
    expect(runGate(JSON.stringify({ ...docsSkippedJobs, changes: { result: 'failure' } }), {
      CI_SKIPPED_BY_CHANGES: 'true',
    }).status).toBe(1);
  });

  it.each(Object.keys(successfulJobs))('rejects a missing %s job', (job) => {
    const results = { ...successfulJobs };
    delete results[job];
    const gate = runGate(JSON.stringify(results));
    expect(gate.status).toBe(1);
    expect(gate.stderr).toContain(job);
  });

  it.each(['failure', 'cancelled', 'skipped', 'in_progress'])('rejects %s in any required job when full CI is required', (result) => {
    for (const job of Object.keys(successfulJobs)) {
      const gate = runGate(JSON.stringify({ ...successfulJobs, [job]: { result } }));
      expect(gate.status).toBe(1);
      expect(gate.stderr).toContain(job);
    }
  });

  it.each(['', 'not-json', 'null', '[]', '"success"', '{}'])('fails closed for malformed or incomplete results (%s)', (results) => {
    expect(runGate(results).status).toBe(1);
  });

  it('also rejects failure in an additional dependency', () => {
    const gate = runGate(JSON.stringify({ ...successfulJobs, 'extra-suite': { result: 'failure' } }));
    expect(gate.status).toBe(1);
    expect(gate.stderr).toContain('extra-suite');
  });
});
