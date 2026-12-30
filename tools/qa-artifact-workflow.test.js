// @vitest-environment node
import { readFile } from 'node:fs/promises';
import { parse } from 'yaml';
import { describe, expect, it, vi } from 'vitest';
import { selectedSuites, suites } from './run-regression-qa.js';

const workflow = parse(await readFile(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8'));
const stepsFor = (job) => workflow.jobs[job].steps;
const namedStep = (job, name) => stepsFor(job).find((step) => step.name === name);

describe('parallel CI and sanitized QA artifacts', () => {
  it('triggers CI on PRs and integration/release pushes without duplicate feature push runs', () => {
    expect(workflow.on.push.branches).toEqual(['main', 'develop']);
    expect(workflow.on.pull_request.branches).toEqual(['main', 'develop']);
    // PR runs are superseded by newer pushes; integration/release commits each keep a full result.
    expect(workflow.concurrency.group)
      .toBe("${{ github.workflow }}-${{ github.event_name == 'pull_request' && github.ref || github.sha }}");
    expect(workflow.concurrency['cancel-in-progress']).toBe(true);
  });

  it('requires every independent suite even when a dependency fails or is skipped', () => {
    const gate = workflow.jobs['test-and-build'];
    expect([...gate.needs].sort()).toEqual([
      'apache-service-qa', 'changes', 'contact-qa', 'lint', 'motion-qa', 'passive-qa',
      'production-build', 'regression-qa', 'secret-scan', 'telemetry-qa', 'unit-tests',
    ]);
    expect(gate.if).toBe('${{ always() }}');
    const check = namedStep('test-and-build', 'Require every CI job to succeed');
    expect(check.env.CI_JOB_RESULTS).toBe('${{ toJSON(needs) }}');
    expect(check.env.CI_SKIPPED_BY_CHANGES).toBe("${{ needs.changes.outputs.code_changed == 'false' }}");
    expect(check.run).toBe('node tools/check-ci-results.js');
    for (const job of ['lint', 'unit-tests', 'production-build', 'contact-qa', 'motion-qa', 'telemetry-qa']) {
      expect(workflow.jobs[job].needs).toBe('changes');
      expect(workflow.jobs[job].if).toBe("${{ needs.changes.outputs.code_changed == 'true' }}");
    }
    for (const job of ['changes', 'secret-scan']) {
      expect(workflow.jobs[job].needs).toBeUndefined();
      expect(workflow.jobs[job].if).toBeUndefined();
    }
  });

  it('keeps every browser container aligned with the locked Playwright version', async () => {
    const lockfile = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'));
    const browserVersion = lockfile.packages['node_modules/@playwright/test'].version;
    for (const job of ['passive-qa', 'contact-qa', 'motion-qa', 'telemetry-qa', 'regression-qa']) {
      expect(workflow.jobs[job].container).toBe(`mcr.microsoft.com/playwright:v${browserVersion}-noble`);
      // The pinned container already provides matching browsers.
      expect(stepsFor(job).some((step) => step.run?.includes('playwright install'))).toBe(false);
    }
  });

  it('validates the baked Convex URL through one shared script before building or telemetry QA', () => {
    for (const job of ['production-build', 'telemetry-qa']) {
      expect(namedStep(job, 'Validate production-like Convex URL').run).toBe('bash tools/validate-convex-url.sh');
    }
  });

  it('never persists checkout credentials', () => {
    for (const job of Object.keys(workflow.jobs)) {
      for (const step of stepsFor(job).filter((candidate) => candidate.uses?.startsWith('actions/checkout@'))) {
        expect(step.with?.['persist-credentials'], job).toBe(false);
      }
    }
  });

  it('splits contact lifecycle QA into balanced browser-family shards without dropping a project', async () => {
    const contact = workflow.jobs['contact-qa'];
    expect(contact.strategy['fail-fast']).toBe(false);
    const legs = contact.strategy.matrix.include;
    for (const browser of ['chromium', 'webkit']) {
      const family = legs.filter((leg) => leg.browser === browser);
      expect(family.map((leg) => leg.shard)).toEqual(Array.from({ length: family[0].shards }, (_, i) => i + 1));
      expect(new Set(family.map((leg) => leg.shards)).size).toBe(1);
    }
    expect(legs.every((leg) => ['chromium', 'webkit'].includes(leg.browser))).toBe(true);
    expect(namedStep('contact-qa', 'Run mocked contact lifecycle QA').run)
      .toBe('npm run qa:contact-lifecycle:${{ matrix.browser }} -- --shard=${{ matrix.shard }}/${{ matrix.shards }}');

    const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    const { default: contactConfig } = await import('../tests/qa/qa-contact-lifecycle.config.js');
    const projects = (script) => [...script.matchAll(/--project=(\S+)/g)].map((match) => match[1]).sort();
    expect([...projects(scripts['qa:contact-lifecycle:chromium']), ...projects(scripts['qa:contact-lifecycle:webkit'])].sort())
      .toEqual(contactConfig.projects.map((project) => project.name).sort());
  });

  it('shares one complete production build with balanced passive browser shards', () => {
    const passive = workflow.jobs['passive-qa'];
    expect(passive.needs).toBe('production-build');
    expect(passive.strategy['fail-fast']).toBe(false);
    const legs = passive.strategy.matrix.include;
    for (const browser of ['chromium', 'webkit']) {
      const family = legs.filter((leg) => leg.browser === browser);
      // Every shard of each family is present exactly once, so no tests are skipped.
      expect(family.map((leg) => leg.shard)).toEqual(Array.from({ length: family[0].shards }, (_, i) => i + 1));
      expect(new Set(family.map((leg) => leg.shards)).size).toBe(1);
    }
    expect(legs.every((leg) => ['chromium', 'webkit'].includes(leg.browser))).toBe(true);
    const download = stepsFor('passive-qa').find((step) => step.uses === 'actions/download-artifact@v8');
    const upload = stepsFor('production-build').find((step) => step.uses === 'actions/upload-artifact@v7');
    expect(download.with.name).toBe('production-dist');
    expect(upload.with.name).toBe(download.with.name);
    expect(namedStep('production-build', 'Archive validated production bundle').run)
      .toContain('tar -czf "$RUNNER_TEMP/production-dist.tar.gz" dist');
    expect(namedStep('passive-qa', 'Restore production bundle').run).toContain('tar -xzf');
    expect(namedStep('passive-qa', 'Run passive Playwright QA against preview').run)
      .toContain('npm run qa:playwright:ci:${{ matrix.browser }} -- --shard=${{ matrix.shard }}/${{ matrix.shards }}');
  });

  it('runs passive QA against a preview server that it owns and always stops', () => {
    const { run } = namedStep('passive-qa', 'Run passive Playwright QA against preview');
    expect(run).toContain('node ./node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 3000 --strictPort &\npreview_pid=$!');
    expect(run).not.toContain('npm run preview');
    const cleanup = run.match(/^cleanup\(\) \{\n([\s\S]*?)^\}/m)[1];
    expect(cleanup).toContain('kill "$preview_pid"');
    expect(cleanup).toContain('wait "$preview_pid" || true');
    expect(run).toContain('trap cleanup EXIT');

    const poll = run.match(/^for i in [\s\S]*?^done/m)[0];
    expect(poll).toMatch(/if ! kill -0 "\$preview_pid" 2>\/dev\/null; then\n.*exited before becoming ready.*\n\s+exit 1/);
    expect(poll).toContain('curl --fail --silent "$QA_PREVIEW_URL"');
    expect(poll).not.toContain('--show-error');
    // The preview must still be running after it answers.
    expect(run).toContain('curl --fail --silent --show-error "$QA_PREVIEW_URL" >/dev/null\nkill -0 "$preview_pid"\n');
    expect(run).toMatch(/if \[\[ "\$\{\{ matrix\.browser \}\}" == "chromium" && "\$\{\{ matrix\.shard \}\}" == "1" \]\]; then\n\s+npm run qa:seo\nfi/);
  });

  it('splits the passive CI project set into browser families without dropping a project', async () => {
    const { scripts } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
    const projects = (script) => [...script.matchAll(/--project=(\S+)/g)].map((match) => match[1]).sort();
    expect([...projects(scripts['qa:playwright:ci:chromium']), ...projects(scripts['qa:playwright:ci:webkit'])].sort())
      .toEqual(projects(scripts['qa:playwright:ci']));
    for (const family of ['chromium', 'webkit']) {
      expect(scripts[`qa:playwright:ci:${family}`]).toMatch(/^playwright test -c tests\/qa\/qa\.config\.js /);
    }
    expect(projects(scripts['qa:playwright:ci:webkit']).every((name) => name.startsWith('preview-webkit-'))).toBe(true);
    expect(projects(scripts['qa:playwright:ci:chromium']).some((name) => name.includes('webkit'))).toBe(false);
  });

  it('checks Apache routing against the same complete production bundle and gates delivery', () => {
    const apache = workflow.jobs['apache-service-qa'];
    expect(apache.needs).toBe('production-build');
    const download = stepsFor('apache-service-qa').find((step) => step.uses === 'actions/download-artifact@v8');
    expect(download.with.name).toBe('production-dist');
    expect(namedStep('apache-service-qa', 'Restore production bundle').run).toContain('tar -xzf');
    expect(namedStep('apache-service-qa', 'Check service routes under Apache HTTPS').run).toBe('npm run qa:apache-services');
    expect(workflow.jobs['test-and-build'].needs).toContain('apache-service-qa');
  });

  it('runs isolated telemetry after Convex URL validation with local-only safe artifacts', () => {
    const telemetry = workflow.jobs['telemetry-qa'];
    expect(telemetry.strategy['fail-fast']).toBe(false);
    expect(telemetry.strategy.matrix.browser).toEqual(['chromium', 'webkit']);
    const steps = stepsFor('telemetry-qa');
    expect(steps.findIndex((step) => step.name === 'Run fake telemetry boundary QA'))
      .toBeGreaterThan(steps.findIndex((step) => step.name === 'Validate production-like Convex URL'));
    expect(namedStep('telemetry-qa', 'Run fake telemetry boundary QA').run).toBe('npm run qa:telemetry-boundary');
    expect(namedStep('telemetry-qa', 'Verify production Replay consent lifecycle with synthetic transport').run)
      .toBe('npm run qa:replay-consent -- --project=${{ matrix.browser }}');
    for (const job of ['passive-qa', 'contact-qa', 'motion-qa', 'telemetry-qa']) {
      expect(workflow.jobs[job].env.QA_LOCAL_ONLY).toBe('1');
      expect(workflow.jobs[job].env.QA_ARTIFACT_SAFE_MODE).toBe('1');
    }
  });

  it('shards individual motion tests while keeping one worker per runner', async ({ onTestFinished }) => {
    // Avoid creating a temporary output directory when loading the config.
    vi.stubEnv('QA_MOTION_OUTPUT_DIR', 'unused');
    onTestFinished(() => vi.unstubAllEnvs());
    const { default: motion } = await import('../tests/qa/qa-motion.config.js');
    expect(motion).toMatchObject({ fullyParallel: true, workers: 1 });
  });

  it('runs every motion browser and viewport project on isolated runners with complete shard coverage', () => {
    const motion = workflow.jobs['motion-qa'];
    expect(motion.strategy['fail-fast']).toBe(false);
    const legs = motion.strategy.matrix.include;
    for (const browser of ['chromium', 'webkit']) {
      for (const viewport of ['desktop', 'mobile']) {
        const group = legs.filter((leg) => leg.browser === browser && leg.viewport === viewport);
        expect(group.length).toBeGreaterThan(0);
        expect(group.map((leg) => leg.shard)).toEqual(Array.from({ length: group[0].shards }, (_, i) => i + 1));
        expect(new Set(group.map((leg) => leg.shards)).size).toBe(1);
      }
    }
    const run = namedStep('motion-qa', 'Run reduced-motion regression QA').run;
    expect(run).toContain('--project=motion-${{ matrix.browser }}-${{ matrix.viewport }} --shard=${{ matrix.shard }}/${{ matrix.shards }}');
    expect(run).toContain('xvfb-run --auto-servernum npm run qa:motion -- --headed');
  });

  it('uploads reconstructed allowlisted JSON under unique shard names for seven days', () => {
    const sanitize = namedStep('passive-qa', 'Reconstruct sanitized passive QA artifacts');
    expect(sanitize.id).toBe('sanitize-qa-artifacts');
    expect(sanitize.if).toBe('always()');
    const upload = namedStep('passive-qa', 'Retain sanitized passive QA artifacts');
    expect(upload.if).toBe("always() && steps.sanitize-qa-artifacts.outcome == 'success'");
    expect(upload.with.name).toBe('passive-qa-sanitized-${{ matrix.browser }}-${{ matrix.shard }}');
    expect(upload.with.path.trim().split('\n')).toEqual([
      'qa-artifacts/summary.json', 'qa-artifacts/failure-results.json',
    ]);
    expect(upload.with['if-no-files-found']).toBe('ignore');
    expect(upload.with['retention-days']).toBe(7);
  });

  it('covers every regression suite exactly once across four jobs sharing the validated build', () => {
    const job = workflow.jobs['regression-qa'];
    expect(job.needs).toBe('production-build');
    expect(job.strategy['fail-fast']).toBe(false);
    const groups = job.strategy.matrix.suites;
    expect(groups).toHaveLength(4);
    const scheduled = groups.flatMap(group => selectedSuites(['--suites', group]));
    // Each whole suite or each of its disjoint Playwright shards must appear once.
    const expected = suites.flatMap(({ name }) => name === 'consent-layout'
      ? ['consent-layout:1/2', 'consent-layout:2/2'] : [name]);
    expect(scheduled.map(({ name, shard }) => shard ? `${name}:${shard}` : name).sort()).toEqual(expected.sort());
    const download = job.steps.find(step => step.uses === 'actions/download-artifact@v8');
    expect(download.with.name).toBe('production-dist');
    expect(namedStep('regression-qa', 'Run regression QA').run)
      .toBe('node tools/run-regression-qa.js --suites "${{ matrix.suites }}"');
    expect(namedStep('lint', 'Run ESLint').run).toBe('npm run lint');
  });
});
