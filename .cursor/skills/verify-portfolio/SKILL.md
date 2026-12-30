---
name: verify-portfolio
description: Drive the vivekapatel.com portfolio the way a visitor does and prove it. Use before claiming a UI, routing, consent, or content change is done. Definition of done is npm run verify.
---

# Verify the portfolio

The site is the Vite preview of the production build at `http://127.0.0.1:3000`. Definition of done is `npm run verify` (lint, unit tests, production build, then the regression suites in CI order). Do not submit the contact form to a live backend.

## Launch

From the repo root, with the Node version in `.nvmrc`:

```bash
npm ci --no-audit --no-fund
npm run build
npm run preview
```

Ready when `curl --fail --silent http://127.0.0.1:3000` returns HTML. Record the preview PID. `npm run qa:regressions` starts that preview itself when nothing is listening, and stops only the process it started.

One preview at a time on port 3000. Do not start a second one.

## Doctor

```bash
curl --fail --silent --output /dev/null http://127.0.0.1:3000
test -s dist/index.html && node -p "process.version"
```

Doctor fails if the port is closed, `dist/index.html` is missing, or the server is not the preview you started. Re-run launch. Do not drive a dev server (`npm run dev`) for these suites; they measure the production build.

## Drive

Prefer the suite named in the feature map. Each script points at the preview when given its base URL. `npm run qa:regressions` sets those URLs and `QA_LOCAL_ONLY=1`.

One suite:

```bash
QA_PREVIEW_URL=http://127.0.0.1:3000 node tools/run-regression-qa.js --suite <name>
```

Stable handles the specs already use: `h1`, `#main-content`, `#site-footer`, `header`, `[role=dialog]`, link names such as `Request a Project Estimate`, `Contact Me`, `View my Upwork profile (opens in a new tab)`.

Full gate, same order as CI:

```bash
npm run verify
```

## Evidence

All 11 suites share `tests/qa/qa-regression.config.js`. Each run writes Playwright results, and a JSON report for most suites, to `QA_*_OUTPUT_DIR` or to a unique `portfolio-<suite>-<pid>-<uuid>` directory under the system temp directory. The specs assert in place and do not save captures, except `qa-route-metadata.spec.js:34-35`, which still attaches a geometry JSON and a fallback PNG. `--list` writes nothing. Copy the command log to `/tmp/portfolio-verify/<suite>.log`. A proof shows the command, the exit code, and the resulting page state (URL, heading, the assertion that failed or passed). Do not use a test-only setter. Contact suites must not POST to production; budget QA asserts the submit count stays 0.

## Cleanup

Kill the preview PID you started (`kill <pid>`). Do not `killall node` or `pkill vite`. Leave `/tmp/portfolio-verify/` and the `portfolio-<suite>-*` temp dirs in place while they are evidence, including the JSON and PNG that `qa-route-metadata.spec.js:34-35` attaches. `npm run qa:regressions` already kills a preview it started.

## Feature map

Read `features/README.md`, then the feature file. The map is the list of user-facing surfaces and the spec that covers each.

## Maintenance

When a route or a primary control changes, update the feature file in the same PR. Re-run that suite before finishing.
