# Policies

`/legal/` and `/data-policy/` are the privacy and cookie policy routes.

## Sub-features

- `policy-reading` checks one `h1`, no overflow, and no curly-quote or ellipsis drift in the measured text.

## How to get to it (user POV)

- Open `/legal/` or `/data-policy/`.
- Follow the policy links in the footer.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite typography` (spec `tests/qa/qa-typography.spec.js`).

- **Open a policy.** The suite visits `/legal/` and `/data-policy/` after the loading heading clears.
- **Proof.** One `h1` per page and `measured.punctuation` is empty. Exit code 0.

## Gotchas

- Both routes are lazy. The fallback heading is "Loading page" until the chunk arrives.
