# CrewQuote

A construction estimating tool: crew size, price for a target margin, labor ceiling on a fixed budget, and profit left.

Website: https://crewquotingeasily.github.io/crewquote/

    npm install
    npm run dev                # work on it
    npm test                   # calculation, storage, import and quote tests
    npm run build              # writes one self-contained file, dist/index.html
    node tests/browser.cjs     # end-to-end check of the built file (needs Playwright and Chromium)
    node tests/framed.cjs      # the same page inside Claude, with stand-in answers
    node tests/picker.cjs      # picking jobs without AI, with the network blocked
    node tests/website.cjs     # connecting an API key on the website, with stand-in answers

`dist/index.html` runs on its own: open it in a browser or put it on any static host. Every push to `main` is tested, built and put on the website by `.github/workflows/site.yml`.

- `src/engine.ts` every calculation, no UI. Exact decimals.
- `src/model.ts` the estimate document and the sample job.
- `src/customer.ts` the allow-list: the only fields a customer quote can contain.
- `src/catalog.ts` the jobs that can be picked without AI, by trade, with rough starting speeds. `src/picks.ts` turns picked jobs into ordinary tasks and material lines; `src/picker.tsx` is the screen.
- `src/describe.ts` "Describe the job": the prompt, the checks on the AI's answer, and how it fills the task list.
- `src/rates.ts` current rates: what to look up, and which answers are trusted enough to use.
- `src/readiness.ts` what still needs confirming.
- `src/storage.ts` browser saving, backup export and validated import.
- `src/explain.ts` the summary sentence and "Show the math".
- `src/sections.tsx`, `src/panels.tsx`, `src/main.tsx` the interface.

Choices worth knowing:

- Percentage contingency applies to nonlabor costs only, so the labor budget formula stays exact.
- Under "actual hours", nobody is paid while waiting on a crew limit. Use "full shifts" if they are.
- With the owner on a one-wage crew, the owner is one of the workers and works an equal share of the hours.
- In a mixed crew the hours entered per role are the payroll; coverage is checked against the work.
- "Describe the job" asks Claude when the page is open in Claude, and Gemini on the website, with the visitor's own free key (`src/gemini.ts`). It moves to the next free model when one is used up. The AI drafts tasks; the engine does the arithmetic. Without a key, tasks are typed in.
- Picking jobs needs no AI and no network. The starting speeds are rough: the main whole jobs were checked against published hour ranges, the rest are general estimates. A speed the contractor changes is reused on their next job. Pay can differ per job; the crew line then uses the hours-weighted average.
- Rate lookups need web search, which free Gemini keys don't have on current models, so on the website they need the visitor's own Claude API key (`src/api.ts`). Keys (`src/keys.ts`) stay in the browser and are never put in this repository.
- Looked-up rates come from web search through Claude. A price moves by itself only while it is still the looked-up value; typed prices, unconfirmed sources and jumps over 50% wait for a tap. Estimates that are ready to send don't move.
- No local wage, tax or overtime rule is built in.
