# Case studies

`/case-studies/` lists published stories and links into a project page.

## Sub-features

- `case-list` renders one `h1` and the story cards.
- `case-axe` runs the semantics rules with the consent dialog closed and open.

## How to get to it (user POV)

- Open `/case-studies/`.
- Follow "Case studies" in the header.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite semantics` (spec `tests/qa/qa-semantics.spec.js`).

- **Open the collection.** The suite visits `/case-studies/`, focuses the logo, and opens Manage Consent.
- **Proof.** axe rules `heading-order`, `landmark-complementary-is-top-level`, and `definition-list` report no violations. Exit code 0.

## Gotchas

- Needs `axe-core` at `node_modules/axe-core/axe.min.js` (the config sets `QA_AXE_PATH`).
- The home portrait chips are covered by the same suite, not by an `aria-hidden` attribute on the text node.
