import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLoopbackPreviewUrl } from '../tests/qa/qa-local-only.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const previewUrl = process.env.QA_PREVIEW_URL || 'http://127.0.0.1:3000';

/** Hand-run Playwright configs, in local execution order. */
export const suites = [
  { name: 'action-family', script: 'qa:action-family', urlEnv: 'QA_ACTION_BASE_URL' },
  { name: 'budget', script: 'qa:budget', urlEnv: 'QA_BUDGET_BASE_URL' },
  { name: 'color-scheme', script: 'qa:color-scheme', urlEnv: 'QA_COLOR_SCHEME_BASE_URL' },
  { name: 'consent-layout', script: 'qa:consent-layout', urlEnv: 'QA_CONSENT_BASE_URL' },
  { name: 'contact-social-targets', script: 'qa:contact-social-targets', urlEnv: 'QA_CONTACT_SOCIAL_BASE_URL' },
  { name: 'entry-bundle', script: 'qa:entry-bundle', urlEnv: 'QA_ENTRY_BASE_URL' },
  { name: 'footer-targets', script: 'qa:footer-targets', urlEnv: 'QA_FOOTER_BASE_URL' },
  { name: 'navigation-ctas', script: 'qa:navigation-ctas', urlEnv: 'QA_NAVIGATION_CTA_BASE_URL' },
  { name: 'route-metadata', script: 'qa:route-metadata', urlEnv: 'QA_PREVIEW_URL' },
  { name: 'semantics', script: 'qa:semantics', urlEnv: 'QA_SEMANTICS_BASE_URL' },
  { name: 'typography', script: 'qa:typography', urlEnv: 'QA_TYPOGRAPHY_BASE_URL' },
];

// Reuse a running preview only if it serves this checkout's production build.
export async function probePreview(url, indexHtml) {
  assertLoopbackPreviewUrl(url);
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3000) })
    .catch((error) => {
      if (error.cause?.code === 'ECONNREFUSED') return null;
      throw error;
    });
  if (!response) return false;
  if (response.status !== 200 || await response.text() !== indexHtml) {
    throw new Error(`Preview at ${url} does not match dist/index.html. Stop the other server or set QA_PREVIEW_URL to a free loopback port.`);
  }
  return true;
}

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn('npm', args, {
      cwd: repoRoot,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
    child.once('error', reject);
    child.on('exit', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`npm ${args.join(' ')} exited ${code}`));
    });
  });
}

async function ensurePreview() {
  const indexHtml = await readFile(path.join(repoRoot, 'dist/index.html'), 'utf8');
  if (await probePreview(previewUrl, indexHtml)) return null;
  const { hostname, port, protocol } = new URL(previewUrl);
  if (protocol !== 'http:') throw new Error('Automatic Vite preview requires a loopback HTTP URL.');
  const { preview } = await import('vite');
  return preview({
    root: repoRoot,
    preview: { host: hostname === '[::1]' ? '::1' : hostname, port: Number(port || 80), strictPort: true },
  });
}

export function selectedSuites(argv) {
  if (!argv.length) return suites;
  const selections = [];
  for (let index = 0; index < argv.length; index += 2) {
    const flag = argv[index];
    if (flag !== '--suite' && flag !== '--suites') throw new Error(`Unknown option "${flag}"`);
    const value = argv[index + 1];
    if (!value) throw new Error(`Missing value for ${flag}`);
    selections.push(...(flag === '--suites' ? value.split(',') : [value]));
  }
  const seen = new Set();
  return selections.map((selection) => {
    const [name, shard, extra] = selection.trim().split(':');
    const suite = suites.find((candidate) => candidate.name === name);
    if (!suite) throw new Error(`Unknown regression suite "${name}". Known: ${suites.map((item) => item.name).join(', ')}`);
    if (seen.has(name)) throw new Error(`Duplicate regression suite "${name}"`);
    seen.add(name);
    if (shard !== undefined) {
      if (name !== 'consent-layout' || !['1/2', '2/2'].includes(shard) || extra !== undefined) {
        throw new Error(`Invalid regression shard "${selection}"`);
      }
      return { ...suite, shard };
    }
    return suite;
  });
}

export async function runRegressionQa(argv = process.argv.slice(2), { startPreview = ensurePreview, runSuite = run } = {}) {
  const selected = selectedSuites(argv);
  const preview = await startPreview();
  const failures = [];
  try {
    for (const suite of selected) {
      const env = {
        QA_LOCAL_ONLY: '1',
        QA_PREVIEW_URL: previewUrl,
        QA_PROD_URL: previewUrl,
        QA_LIVE_CONTACT_SUBMIT: '0',
        QA_ARTIFACT_SAFE_MODE: '1',
        [suite.urlEnv]: previewUrl,
      };
      const args = ['run', suite.script];
      if (suite.shard) args.push('--', `--shard=${suite.shard}`);
      console.log(`\n== regression ${suite.name} ==`);
      try {
        await runSuite(args, env);
      } catch (error) {
        // Keep the other suites in a packed job independent, as in the matrix.
        failures.push(error.message);
      }
    }
    if (failures.length) throw new Error(failures.join('\n'));
  } finally {
    await preview?.close();
  }
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  runRegressionQa().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
