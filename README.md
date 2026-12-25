# CrewQuote

A construction estimating tool: crew size, price for a target margin, labor ceiling on a fixed budget, and profit left.

    npm install
    npm run dev                # work on it
    npm test                   # calculation, storage, import and quote tests
    npm run build              # writes one self-contained file, dist/index.html
    node tests/browser.cjs     # end-to-end check of the built file (needs Playwright and Chromium)

`dist/index.html` runs on its own: open it in a browser or put it on any static host.

- `src/engine.ts` every calculation, no UI. Exact decimals.
- `src/model.ts` the estimate document and the sample job.
- `src/customer.ts` the allow-list: the only fields a customer quote can contain.
- `src/readiness.ts` what still needs confirming.
- `src/storage.ts` browser saving, backup export and validated import.
- `src/explain.ts` the summary sentence and "Show the math".
- `src/sections.tsx`, `src/panels.tsx`, `src/main.tsx` the interface.

Choices worth knowing:

- Percentage contingency applies to nonlabor costs only, so the labor budget formula stays exact.
- Under "actual hours", nobody is paid while waiting on a crew limit. Use "full shifts" if they are.
- With the owner on a one-wage crew, the owner is one of the workers and works an equal share of the hours.
- In a mixed crew the hours entered per role are the payroll; coverage is checked against the work.
- No local wage, tax or overtime rule is built in.
