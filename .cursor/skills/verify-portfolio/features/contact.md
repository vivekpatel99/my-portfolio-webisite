# Contact

`/contact/` is the inquiry form plus LinkedIn and GitHub links.

## Sub-features

- `social-targets` checks the two profile links are 44px, named, and `rel="noopener noreferrer"`.
- `budget` changes the budget control from the keyboard and does not submit.

## How to get to it (user POV)

- Open `/contact/`.
- Use "Contact Me" in the footer or "Request a Project Estimate" in the header.

## Driving it with Playwright

Preconditions:

- Preview is healthy at `http://127.0.0.1:3000`.
- `node tools/run-regression-qa.js --suite contact-social-targets`
- `node tools/run-regression-qa.js --suite budget`

- **Open contact.** Both suites go to `/contact/`.
- **Proof.** Social anchors expose `noopener noreferrer`. Budget QA leaves `__budgetSubmitCount` at 0. Exit code 0.

## Gotchas

- Do not press the real submit control against production Convex. These suites must not POST.
