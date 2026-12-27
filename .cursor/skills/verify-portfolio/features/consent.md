# Consent

The cookie dialog is the first-visit banner. Manage Consent reopens it.

## Sub-features

- `consent-layout` checks the banner does not cover the page anchor at 390 and 1280, with and without reduced motion.

## How to get to it (user POV)

- Open any page with no `cookie_consent_preferences` in localStorage.
- Activate "Manage Consent" after a choice is stored.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite consent-layout` (spec `tests/qa/qa-consent-layout.spec.js`).

- **See the dialog.** The suite looks for the dialog named like "we value your privacy".
- **Proof.** The spacer and the first paragraph in `main` stay clear of the banner. Exit code 0.

## Gotchas

- Seeding consent hides the banner. The layout suite covers both the first visit and the stored-choice state.
