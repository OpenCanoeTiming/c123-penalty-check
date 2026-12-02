# Testing Guide

This document describes testing infrastructure for c123-scoring.

## Test Types

### Unit Tests (Vitest)

Unit tests verify individual functions and React hooks. Located alongside source files with `.test.ts` extension.

**Running unit tests:**

```bash
# Run all unit tests
npm run test

# Run in watch mode
npm run test:watch

# Run with coverage
npm run test:coverage
```

**Test files:**

| File | Coverage |
|------|----------|
| `src/utils/gates.test.ts` | Gates parsing functions (OnCourse/Results format) |
| `src/hooks/useSchedule.test.ts` | Schedule parsing and race filtering |
| `src/hooks/useGateGroups.test.ts` | Gate grouping logic and localStorage |
| `src/hooks/useCheckedState.test.ts` | Protocol checking state management |

### E2E Tests (Playwright)

End-to-end tests verify complete user flows. Located in `tests/` directory.

**Running E2E tests:**

```bash
# Run all E2E tests
npm run test:e2e

# Run with UI
npm run test:ui

# Run specific test file
npx playwright test e2e.spec.ts
```

**Test files:**

| File | Description |
|------|-------------|
| `tests/e2e.spec.ts` | Core functionality on a fixture (status, settings, layout, accessibility) |
| `tests/screenshots-static.spec.ts` | Static UI states (no server required) |
| `tests/screenshots-with-data.spec.ts` | Race-data states on synthetic fixtures, asserted and compared to screenshots (no server) |

## Test Data

### Static XML Captures

XML files with complete race data. Useful for manual testing and understanding data structure.

**Location:** `../c123-protocol-docs/captures/`

**Files:**
- `xboardtest02_jarni_v1.xml` - Spring slalom 2024
- `2024-LODM-fin.xml` - LODM 2024 (complex race with Cross)

**Usage with c123-server:**

```bash
# Terminal 1: Start c123-server with static XML
cd ../c123-server
npm start -- --xml ../c123-protocol-docs/captures/xboardtest02_jarni_v1.xml

# Terminal 2: Start c123-scoring dev server
npm run dev
```

**Limitations:** Static XML shows final race state only, no live updates.

### Live Recordings

Recorded race days (chunked JSONL, format v3), fetched from GitHub Releases on demand. Simulates a live race with competitors starting, on course, and finishing.

**List available recordings:** `node tools/recordings-cli.js list` (in `../c123-protocol-docs`). Format and player documentation: `../c123-protocol-docs/recordings/README.md`.

The screenshot pipeline uses `2026-04-19-jarni-ne-odp` (a two-day event, Saturday + Sunday).

**Usage with player:**

```bash
# Terminal 1: Start player (emulates C123 on TCP:27333, writes the XML file)
cd ../c123-protocol-docs
node tools/recordings-cli.js fetch 2026-04-19-jarni-ne-odp
node tools/player.js "$(node tools/recordings-cli.js path 2026-04-19-jarni-ne-odp)" \
  --autoplay --xml-out /tmp/c123-replay.xml

# Terminal 2: Start c123-server (connects to the player)
cd ../c123-server
npm start -- --host 127.0.0.1 --xml /tmp/c123-replay.xml --no-discovery --no-tray

# Terminal 3: Start c123-penalty-check
npm run dev
```

**Player options:**
- `--speed 2` - 2x playback speed
- `--start-at-race K1W_BR1_19` - Start at the beginning of a race
- `--loop` - Continuous replay

### Synthetic Fixtures in Playwright

`?source=fixture&fixture=<id>` plays `tests/fixtures/synthetic/<id>.json` without a server. The helper `openFixture` (`tests/helpers/fixture-page.ts`) installs the page clock, opens the tablet and plays the first N steps after the hydration step by advancing that clock, so a state is reached by a step count, not by waiting. CI runs `screenshots-static.spec.ts`, `screenshots-with-data.spec.ts` and `e2e.spec.ts` with `--ignore-snapshots`; the screenshot baselines stay local (`--update-snapshots`).

### Test Fixtures

JSON fixtures for unit tests.

**Location:** `src/test/fixtures/`

**Files:**
- `sample-data.ts` - Gate strings, configs, competitor data

**Adding new fixtures:**

1. Extract data from JSONL recording or XML capture
2. Create typed fixture in `sample-data.ts`
3. Use in tests via import

## Screenshots

Screenshots are used for documentation and visual regression.

**Location:** `docs/screenshots/`

**Generating screenshots:**

```bash
# Full pipeline: static screenshots, then player + c123-server + data screenshots
./scripts/take-screenshots.sh

# Static states only (no server)
./scripts/take-screenshots.sh --static-only
```

Both need ports 27123 and 27333 free - static screenshots capture the disconnected state. Data tests whose preconditions aren't met (no server, no race data, no gate groups) are skipped and print a `[Skip]` line with the reason, rather than passing on an empty app. Override the replay with `RECORDING`, `START_RACE` and `SPEED` environment variables.

**Current screenshots:**

| Screenshot | Description |
|------------|-------------|
| `01-disconnected.png` | No connection state |
| `02-connecting.png` | Connecting animation |
| `03-settings-panel.png` | Settings modal (Server tab) |
| `04-settings-keyboard.png` | Keyboard shortcuts tab |
| `05-no-races.png` | Connected, no active races |
| `07-race-selector.png` | Race dropdown with options |
| `08-grid-finished.png` | Main grid with results |
| `09-grid-cell-focus.png` | Focused penalty cell |
| `10-grid-oncourse-section.png` | On-course section |
| `11-gate-group-switcher.png` | Gate group buttons |
| `12-gate-group-editor.png` | Gate group editor modal |
| `13-competitor-actions.png` | Competitor context menu |
| `14-check-progress.png` | Footer with check progress |
| `15-mobile-view.png` | Mobile responsive layout |
| `16-mobile-settings.png` | Settings on mobile |

## Creating New Recordings

Use the recorder tool to capture live C123 data:

```bash
cd ../c123-protocol-docs/tools
node recorder.js <C123_IP>
# Press Ctrl+C to stop
# Output: recordings/rec-YYYY-MM-DDTHH-MM-SS.jsonl
```

## Debugging Tests

### Playwright Debug Mode

```bash
# Run with browser visible
npx playwright test --headed

# Debug specific test
npx playwright test e2e.spec.ts --debug

# Generate trace
npx playwright test --trace on
```

### Vitest Debug

```bash
# Run specific test with verbose output
npm run test -- --reporter=verbose gates.test.ts
```

## CI/CD

Tests are configured to run on CI but workflow is not yet implemented (see PLAN.md Faze 15.5).

**Recommended CI steps:**

1. `npm ci`
2. `npm run lint`
3. `npm run test`
4. `npm run build`
5. `npx playwright install --with-deps`
6. `npm run test:e2e`
