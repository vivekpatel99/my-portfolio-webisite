# Home

The home page is the section stack at `/`: hero, portfolio, services, testimonials, about, and the closing call to action.

## Sub-features

- `home-actions` checks hero and page actions share size and type.
- `home-heading` is the single visible `h1` after the loading fallback is gone.

## How to get to it (user POV)

- Open `/`.
- Use the header logo, which returns to `/`.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite action-family` (spec `tests/qa/qa-action-family.spec.js`).

- **Open home.** The suite goes to `/` and waits until no heading named `Loading page` remains.
- **Proof.** One `h1` is visible and every `.detection-action` meets the 44px target. Exit code 0.

## Gotchas

- Do not assert `h1` while the lazy-route fallback is mounted. That fallback is its own heading.
- The hero portrait chips are decorative. `semantics` checks they stay out of the accessibility tree.
