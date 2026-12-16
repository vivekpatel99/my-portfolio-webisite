# Portfolio verification map

Preview the production build at `http://127.0.0.1:3000`. Run `npm run verify` for the full gate. For one surface, run the suite named below via `node tools/run-regression-qa.js --suite <name>`.

## Baseline

- `dist/` is the build `npm run verify` just produced.
- Consent is seeded by the suites (`cookie_consent_preferences`). Do not click Accept on a live analytics host.
- Do not submit the contact form to Convex.

## Features

- [Home](./home.md) — `action-family` on `/`
- [Case studies](./case-studies.md) — `semantics` on `/case-studies/`
- [Project pages](./project-pages.md) — `typography` on `/project/ai-invoice-processing-automation/`
- [Services](./services.md) — `action-family` on `/services/data-extraction-automation-sprint/`
- [Contact](./contact.md) — `contact-social-targets` and `budget` on `/contact/`
- [Consent](./consent.md) — `consent-layout`
- [Policies](./policies.md) — `typography` on `/legal/` and `/data-policy/`

Cross-cutting suites in the same CI matrix: `color-scheme`, `entry-bundle`, `footer-targets`, `navigation-ctas`, `route-metadata`.
