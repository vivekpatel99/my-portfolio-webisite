# Services

A service offer is `/services/<id>/`. Known offers render their own heading while the detail chunk loads.

## Sub-features

- `service-actions` checks the offer's actions use the shared action geometry.

## How to get to it (user POV)

- Open `/services/data-extraction-automation-sprint/`.
- Follow a service link from the home services section.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite action-family` (spec `tests/qa/qa-action-family.spec.js`).

- **Open the offer.** The suite visits `/services/data-extraction-automation-sprint/` after the loading heading clears.
- **Proof.** Actions on that route meet the same geometry checks as the home actions. Exit code 0.

## Gotchas

- Held-chunk loading copy is already covered by passive `qa-service-loading`, which is not this suite.
