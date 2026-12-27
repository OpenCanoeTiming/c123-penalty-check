# Testing Guide

Tiers and the `Clock` rule: c123-server `docs/arch/TEST-ARCHITECTURE.md` §3, §5. This repository holds
tier 3 (behaviour on a played fixture), component and unit tests, Playwright specs on fixtures, and one
tier-4 script. It holds no tier-1 test: the tablet implements no merge rule.

## Unit and tier-3 tests (Vitest)

Located beside the source, `*.test.ts(x)`.

```bash
npm test                 # all of them, once
npm run test:watch
npm run test:coverage
```

Where to look:

| Folder | What it proves |
|--------|----------------|
| `src/store`, `src/transport` | the entity store and the handshake, `/ws` and liveness on fixtures |
| `src/view` | the view-model: rows, races, checks, flags, write states |
| `src/write`, `src/commands` | the penalty write, its tracking, check and flag commands |
| `src/components`, `src/shell`, `src/live` | what the judge sees and does, on the DOM |
| `src/clock` | the production and the fake `Clock` |
| `src/repoGuards.test.ts`, `src/legacyRemoved.test.ts`, `src/shell/shellBoundary.test.ts`, `src/view/componentBoundary.test.ts` | the repository guards (below) |

Time in tests is the fake `Clock` from `src/clock/fakeClock.ts`, advanced explicitly; a test never patches
global timers.

### Guards

- Timer rule: ESLint (`eslint.config.js`) forbids `Date.now()`, `setTimeout` and the other direct timers in
  all of `src/` except `src/clock`; `src/clock/clock-lint-rule.test.ts` proves the rule fires.
- Import rule: `src/components` and `src/shell` import no data source.
- `src/legacyRemoved.test.ts`: no legacy route or gate parser, no import of a deleted module.
- `src/repoGuards.test.ts`: no import from the OpenCanoeTiming scope other than `@opencanoetiming/c123-contract`
  and `@opencanoetiming/timing-design-system`, and no test that imports a gate-string parser, a merge helper,
  an interpretation helper or a finish detector. This is a heuristic on imports and names; it matches nothing else.

## Synthetic fixtures

`tests/fixtures/synthetic/<id>.json`: a hydration step and the steps that follow, in the contract's own
shapes. `?source=fixture&fixture=<id>` plays one without a server. The helper `openFixture`
(`tests/helpers/fixture-page.ts`) installs the page clock, opens the tablet and plays the first N steps by
advancing that clock, so a state is reached by a step count, not by waiting.

## Playwright specs (Playwright)

```bash
npm run test:e2e                          # all specs; starts the dev server on :5173 if none runs
npx playwright test e2e.spec.ts
```

The two local-only specs run with `npm run test:e2e` and are not part of CI.

| File | Description |
|------|-------------|
| `tests/e2e.spec.ts` | core flow on a fixture (status, settings, layout, accessibility) |
| `tests/reduced-motion.spec.ts` | compositor-driven animation stays behind `prefers-reduced-motion` |
| `tests/screenshots-static.spec.ts` | states without data (no server) |
| `tests/screenshots-with-data.spec.ts` | race-data states from fixtures, asserted in the DOM and compared to baselines |
| `tests/section-handle-glyph.spec.ts` | the section handle never paints over the penalty digit; renders the real grid from `grid-harness.html`; local only |
| `tests/test-grid.spec.ts` | scroll behaviour of a static mock of the grid (`test-grid.html`, not the app); local only |

CI runs the first four with `--ignore-snapshots`: the baselines are kept locally
(`npx playwright test screenshots-with-data.spec.ts --update-snapshots`). The data specs assert their
state in the DOM before each screenshot; none of them is skipped.

## Documentation screenshots

```bash
npx playwright install chromium   # once
node scripts/take-screenshots.mjs [--port 5188] [--headed]
```

The script serves the tablet with Vite's API on its own port, plays fixtures on the page clock and writes
`docs/screenshots/`. No server, no shell, the same in Git Bash and PowerShell. Run it after a visual change.

| Screenshot | Fixture | State |
|------------|---------|-------|
| `01-disconnected.png` | none | no server known |
| `03-settings-panel.png`, `04-settings-keyboard.png`, `05-settings-display.png` | `slalom-k1m-one-run` | Settings tabs |
| `07-race-selector.png` | `slalom-two-classes-two-days` | the race list |
| `08-grid-finished.png`, `18-tablet-landscape.png`, `19-tablet-portrait.png` | `slalom-k1m-populated-grid` | the grid |
| `09-grid-cell-focus.png`, `13-competitor-actions.png` | `slalom-k1m-populated-grid` | a focused cell; the context menu |
| `14-check-progress.png`, `23-verification-states-*.png` | `slalom-k1m-check-stale-reverified` | checks and the footer |
| `15-check-stale.png` | `slalom-k1m-check-stale-reverified` | a stale check |
| `16-flag-open.png` | `slalom-k1m-flag-raised-resolved` | an open flag |
| `17-write-pending.png` | `slalom-k1m-write-stays-pending` | a pending correction |

`02-connecting.png` is written by `tests/screenshots-static.spec.ts`.

## Real-race check (tier 4, local)

`npm run check:race` runs the built tablet against a c123-server dev environment that replays a recording.
It is the one tier-4 script and is not part of CI (the recordings are not public). Setup and the run are
in `CLAUDE.md`, "Real-race check".

## Debugging

```bash
npx playwright test --headed
npx playwright test e2e.spec.ts --debug
npx playwright test --trace on
npm test -- --reporter=verbose src/view/rows.test.ts
```

## CI

`.github/workflows/ci.yml`: job `build` (lint, `tsc --noEmit`, unit tests, build) and job `e2e`
(the four specs above with `--ignore-snapshots`).
