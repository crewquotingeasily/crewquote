# CrewQuote

A construction estimating tool: crew size, price for a target margin, labor ceiling on a fixed budget, and profit left.

Website: https://crewquotingeasily.github.io/crewquote/

    npm install
    npm run dev                # work on it
    npm test                   # calculation, storage, import and quote tests
    npm run build              # writes one self-contained file, dist/index.html
    node tests/browser.cjs     # end-to-end check of the built file (needs Playwright and Chromium)
    node tests/framed.cjs      # the same page inside a sandboxed frame, where files are saved through the viewer
    node tests/picker.cjs      # the four steps, from jobs to customer quote, with the network blocked

`dist/index.html` runs on its own: open it in a browser or put it on any static host. Every push to `main` is tested, built and put on the website by `.github/workflows/site.yml`.

- `src/engine.ts` every calculation, no UI. Exact decimals.
- `src/model.ts` the estimate document and the sample job.
- `src/customer.ts` the allow-list: the only fields a customer quote can contain.
- `src/catalog.ts` the jobs that can be picked, by trade, with rough starting speeds. `src/picks.ts` turns picked jobs into ordinary tasks and material lines; `src/picker.tsx` is the screen.
- `src/readiness.ts` what still needs confirming.
- `src/storage.ts` browser saving, backup export and validated import.
- `src/explain.ts` the summary sentence and "Show the math".
- `src/sections.tsx`, `src/panels.tsx`, `src/main.tsx` the interface.

Choices worth knowing:

- Percentage contingency applies to nonlabor costs only, so the labor budget formula stays exact.
- Under "actual hours", nobody is paid while waiting on a crew limit. Use "full shifts" if they are.
- With the owner on a one-wage crew, the owner is one of the workers and works an equal share of the hours.
- In a mixed crew the hours entered per role are the payroll; coverage is checked against the work.
- There is no AI, no account and no network use: everything runs in the page. The starting speeds are rough: the main whole jobs were checked against published hour ranges, the rest are general estimates. A speed the contractor changes is reused on their next job. Pay can differ per job; the crew line then uses the hours-weighted average.
- No price is shown while any job or cost line is unfinished, so nothing is left out by accident.
- No local wage, tax or overtime rule is built in.
