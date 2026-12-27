# Project pages

A project page is `/project/<slug>/`. The invoice story is the fixture the suites open.

## Sub-features

- `article-measure` checks paragraph measure, rate lines, and the gallery keyboard path.
- `article-heading` is the story `h1`, not the loading fallback.

## How to get to it (user POV)

- Open a story from `/case-studies/`.
- Open `/project/ai-invoice-processing-automation/` directly.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite typography` (spec `tests/qa/qa-typography.spec.js`).

- **Open the article.** The suite goes to `/project/ai-invoice-processing-automation/`.
- **Proof.** One `h1`, no horizontal overflow, and Enlarge image opens a dialog that Escape closes back onto the same button. Exit code 0.

## Gotchas

- Wait until the loading heading is gone before counting `h1` elements.
