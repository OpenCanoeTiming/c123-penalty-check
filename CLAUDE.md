# Claude Code Instructions - C123 Penalty Check

## Project

C123 Penalty Check — web application for penalty verification and correction in canoe slalom races timed with Canoe123. Tablet-optimized UI for comparing digital penalties against paper protocols.

**GitHub:** OpenCanoeTiming/c123-penalty-check | **License:** MIT | **Status:** Migration to the on-site contract in M4 (Rebuild 2026/27); venues run `legacy-2026` (v1.5.2)

---

## Rebuild 2026/27 — read first

- **Design (normative):** c123-server `main`, `docs/arch/` — start at `README.md` (reading order, implementation sequence); then `CONTRACTS.md`, `DECISIONS/ADR-*`, `TEST-ARCHITECTURE.md`. Point to it, never restate it. A default for a case nobody recorded gets no rule; a maintainer ruling is one row in `docs/arch/RULINGS.md`.
- **Legacy line:** venues run tag `legacy-2026`; branch `legacy/2026` takes `fix:` commits only. `main` is the rebuild, in place: replaced code is deleted, never kept beside the new.
- **Releases:** rebuild code reaches no venue. Release Please PRs on `main` stay unmerged during the rebuild (no 1.x release from rebuild code); the rebuild ships as `Release-As: 2.0.0` when M6 Release 1.0 closes (see "Rebuild versioning" below).
- **Target:** the Jarní slalom, early April 2027, slalom only. Everything runs on the new line, the new live included: no shadow run, the legacy line is the fallback. Order of work: server shell → scoreboard → penalty-check → live-mini.
- **Work items:** one issue each in project "Rebuild 2026/27" (https://github.com/orgs/OpenCanoeTiming/projects/3), milestones M2 Server shell · M3 Scoreboard · M4 Penalty-check · M5 Live · M6 Release 1.0 (Jarní slalom). The milestone `Hardening (after Jarní slalom)` is a parking place: nobody works on it before the race.
- **How a change is made:** c123-server `CONTRIBUTING.md`. The failing test is its own commit before the code that passes it; a review blocks only for a defect; no rule or test for a situation nobody recorded. Tiers and the `Clock` rule: `TEST-ARCHITECTURE.md` §3, §5.
- **Client repos:** definition of done = `CLIENT-OBLIGATIONS.md` Common + "c123-penalty-check". A wrong obligation is fixed in c123-server `docs/arch` (same PR as the cited section, or label `obligations-unchanged`), never by deviating here.
- **Upstream provenance** stays in the private c123-protocol-docs repo; public repos state behaviour only, never how it was established.
- **Git:** conventional commits; Release Please owns versions and CHANGELOG; squash merges; `git add <file>`, never commit `.claude/` or `.superpowers/`. Czech with the maintainer, English in code, commits and docs.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                  c123-penalty-check (FE)                    │
│                      React + TypeScript                     │
└─────────────────────────┬───────────────────────────────────┘
                          │
          ┌───────────────┴───────────────┐
          │                               │
          ▼                               ▼
   WebSocket /ws                    REST API
   (real-time data)              (scoring commands)
          │                               │
          └───────────────┬───────────────┘
                          │
                          ▼
┌─────────────────────────────────────────────────────────────┐
│                   c123-server :27123                        │
│                      (Node.js)                              │
└─────────────────────────┬───────────────────────────────────┘
                          │
                          ▼ TCP :27333
┌─────────────────────────────────────────────────────────────┐
│                       Canoe123                              │
└─────────────────────────────────────────────────────────────┘
```

**Key principle:** c123-penalty-check talks only to c123-server, never to Canoe123, and keeps no terminal channel of its own (CONTRACTS §7.3).

---

## Key References

| Purpose | Path |
|---------|------|
| **Definition of done (M4)** | `../c123-server/docs/arch/CLIENT-OBLIGATIONS.md` → Common + "c123-penalty-check" |
| **Target contract** | `../c123-server/docs/arch/CONTRACTS.md` §2.9, §2.10, §7 |
| **Project overview** | `./PROJECT.md` |
| **Server REST API (legacy wire)** | `../c123-server/docs/REST-API.md` |
| **WebSocket protocol (legacy wire)** | `../c123-server/docs/C123-PROTOCOL.md` |
| **Protocol docs** | `../c123-protocol-docs/` |
| **Recordings for testing** | `../c123-protocol-docs/recordings/` |
| **Design system** | `../timing-design-system/` |
| **Private resources** | `./resources-private/` (read-only, not in git; never quote or name its contents in code, commits, issues or PRs) |

---

## Important Rules

1. **Contract first** — this repo consumes CONTRACTS §7; it never works around the server. A missing or wrong server behaviour is an issue (or docs/arch PR) in c123-server, not client logic here.
2. **Tablet-first** — optimized for 1024px/1366px breakpoints
3. **Design system mandatory** — use `@opencanoetiming/timing-design-system`, no inline styles
4. **Screenshots after visual changes** — run `./scripts/take-screenshots.sh`

---

## Communication with c123-server (legacy wire, until M4)

Target (M4): CONTRACTS §7.1–§7.4 and CLIENT-OBLIGATIONS "c123-penalty-check" — one penalty write with an `Idempotency-Key`, no status/mark write, checks and flags on the server; this section is retired with the migration.

### WebSocket (reading data)

Connection: `ws://<server>:27123/ws`

| Type | Content | Usage |
|------|---------|-------|
| `OnCourse` | Competitors on course + penalties | Main data for grid |
| `Results` | Category results | Historical data |
| `RaceConfig` | Gate count, types (N/R) | Grid configuration |
| `Schedule` | Race list + status | Category switching |

### REST API (writing)

```
POST /api/c123/scoring           { "bib": "10", "gate": 5, "value": 2 }
POST /api/c123/remove-from-course { "bib": "10", "reason": "DNS" }
POST /api/c123/timing            { "bib": "10", "channelPosition": "Start" }
```

---

## Project Structure

```
src/
├── App.tsx, main.tsx
├── components/   # ResultsGrid, RaceSelector, FlagDialog, CheckProgress, GateGroupEditor, Settings, Header, Layout, …
├── hooks/        # useC123WebSocket, useScoring, useChecks, useSchedule, useGateGroups, useKeyboardInput, …
├── services/     # http, scoringApi, checksApi, coursesApi, resultsApi, scheduleApi, discovery-client, …
├── store/  styles/  types/  utils/
tests/            # Playwright e2e + screenshots; mock-ws-server.ts (legacy, retired in M4)
resources-private/  # not in git
```

---

## Key Features

1. **Server connection** — WebSocket to c123-server
2. **Race display** — active races from Schedule, active indicators
3. **Competitor grid** — who will race, who is racing, who finished, penalty status
4. **Inline editing** — keyboard control, arrow navigation
5. **Penalty submission** — through c123-server (legacy: `POST /api/c123/scoring`; target: CONTRACTS §7.3)
6. **Gate grouping** — by segments or custom groups
7. **Protocol verification** — marking verified protocols
8. **Persistence** — UI settings and the selected race in localStorage; checks and flags on the server

---

## Development

```bash
# Install
npm install

# Dev server
npm run dev

# Build
npm run build

# Tests
npm test
```

**Against the new server (live path):** in `../c123-server`, `node scripts/dev-env.mjs --recording <id> [--speed N]` starts the recording player and the on-site process on free ports and prints the server's HTTP address; stop it with `node scripts/dev-env.mjs --down`. Run the tablet (`npm run dev`, or `npm run build && npm run preview`) and enter `<host>:<port>` of that address (without `http://`) in Settings → Server. `?source=fixture&fixture=<id>` plays `tests/fixtures/synthetic/<id>.json` instead of a server; commands send nothing there.

### Real-race check (`npm run check:race`, tier 4, local)

Runs the built tablet against a c123-server dev environment that replays a recording: every grid row of every listed race against the server's REST reads, a correction that goes to the player and comes back (and one that stays pending with the echo off), checks, a section and a flag against `/checks`. Not part of CI (the recordings are not public). The script starts no child process: Vite's `build()` and `preview()` API serve the tablet, Playwright's API drives it; temporary files are under the OS temp directory. It works the same in Git Bash and PowerShell (Windows 11, Node 22).

One-time setup, in this repo:

```bash
gh auth refresh -s read:packages          # once
NODE_AUTH_TOKEN=$(gh auth token) npm ci   # PowerShell: $env:NODE_AUTH_TOKEN = (gh auth token); npm ci
npx playwright install chromium           # once
```

Run it, with a recording that holds a two-run race (for example `2026-09-19-2026-nkz-19so`). The dev environment fetches the recording itself and needs `c123-protocol-docs` checked out beside `c123-server` (or `--protocol-docs <dir>` / `C123_PROTOCOL_DOCS`):

```bash
# in ../c123-server (git pull first); the script is defined at speed 20 and refuses another
node scripts/dev-env.mjs --recording 2026-09-19-2026-nkz-19so --speed 20 --state-dir <new empty dir>
# the ports are in <same dir>/state.json: server.port and player.controlPort
# the replay takes about 27 minutes; the script waits for its end and for the state to stop changing
npm run check:race -- --server http://127.0.0.1:<server.port> --control http://127.0.0.1:<player.controlPort>
node scripts/dev-env.mjs --down --state-dir <same dir>
```

Start the dev environment fresh for each run, with a new `--state-dir`: `--down` keeps `.dev-env/data` and the event in it, so a restart on the same state dir is not fresh. A run leaves checks, a flag and two corrections behind, and a second run on the same environment only picks gates it has not touched. Exit code 0 means every part passed; a difference is printed and fails the run. At speed 20 the process's clock runs hours ahead of the browser's, so part 2 sets the page's clock (Playwright `page.clock`) to the process's before it reads the age of a pending correction twice, 12 s apart, and requires it to grow. The player's echo returns within milliseconds, so for the first correction the page receives the frames from its confirmation on 1.5 s late (Playwright's WebSocket routing) to see the pending marker; the server and the player are not touched.

The ten minutes by hand, at speed 1 (`--speed 1`, again with a new `--state-dir`) on the same recording, on a tablet over the LAN or in a browser on the laptop:

```bash
npm run build
npm run preview -- --host
```

The tablet opens `http://<laptop address>:4173` and takes the server's address (`<laptop address>:<server.port>`, without `http://`) in Settings. The on-site process listens on every interface; allow Node on the private network when Windows asks.

**Testing with c123-server (legacy wire):** use the player recipe in `../c123-server/CLAUDE.md` ("Testing with recorded data"), or `./scripts/take-screenshots.sh`, which starts both. Behaviour tests for the migration are tier 3 (TEST-ARCHITECTURE §3.3); `tests/mock-ws-server.ts` is retired then (CLIENT-OBLIGATIONS, rendering clients, "Tests").

---

## Screenshots

**After every visual UI change, update screenshots!**

```bash
# Full pipeline: static tests, then player.js replay + c123-server + Playwright
# (ports 27123/27333 must be free)
./scripts/take-screenshots.sh

# Static screenshots only (no server)
./scripts/take-screenshots.sh --static-only
```

**Test files:**
- `tests/screenshots-static.spec.ts` — without data (loading, disconnected, settings)
- `tests/screenshots-with-data.spec.ts` — with replay data (grid, gates, actions)

---

## Workflow

Rebuild rules: see "Rebuild 2026/27 — read first" above. Every change starts with a GitHub issue.

### 1. Rozbor (Analysis)
- Comment on issue: restate problem, challenge the idea, define scope, identify risks
- Use `/second-opinion` for non-trivial architectural decisions

### 2. Plan
- Use Claude Code plan mode to design implementation
- Post plan summary to issue: key decisions, files to change, approach
- Get user confirmation before implementation

### 3. Implement
- Branch from main: `feat/{N}-{slug}` or `fix-{N}-{slug}`
- Commit incrementally, push regularly
- Comment on issue with progress updates

### 4. PR & Review
- Every issue → PR with `Closes #N`
- Include the verification: commands run, exit codes, CI run link; for a migration item, the CLIENT-OBLIGATIONS lines it closes
- Summarize what changed and why

---

## DEVLOG.md

Append-only record of dead ends, surprising problems, and solutions. Never edit existing entries.

```markdown
## YYYY-MM-DD — Short description

**Problem:** What went wrong or didn't work
**Attempted:** What was tried
**Solution:** What actually worked (or: still open)
**Lesson:** What to remember next time
```

---

## Language

- User communication: **Czech**
- Documentation (README, docs): **English**
- Code, comments, commit messages: **English**

---

## Commit Message Format

```
feat: add penalty grid with keyboard navigation
fix: correct gate grouping logic
refactor: extract WebSocket logic to hook
```

---

## Versioning & Releases

This project uses **Release Please** (commit-based) for automatic versioning. **Never manually bump `package.json` version or edit `CHANGELOG.md`** — Release Please owns both via its rolling release PR.

### How it works

1. Every push to `main` runs `.github/workflows/release-please.yml`.
2. Release Please keeps a rolling **release PR** open (label `autorelease: pending`) that aggregates pending changes and proposes the next version.
3. Merging the release PR creates a commit `chore(main): release X.Y.Z`, tag `vX.Y.Z`, and a GitHub Release with generated CHANGELOG.
4. Penalty-check is a browser app, not an npm package — there is no `publish.yml`. The GitHub Release is the release artifact.

### Commit types and bump rules

| Commit type | Bump | Shown in CHANGELOG |
|---|---|---|
| `feat:` | **minor** | ✓ Features |
| `fix:` / `perf:` | **patch** | ✓ Bug Fixes / Performance |
| `feat!:` or `BREAKING CHANGE:` | **major** | ✓ Features |
| `revert:` | none | ✓ Reverts |
| `docs:` | none | hidden |
| `chore:` / `ci:` / `test:` / `style:` / `refactor:` / `build:` | **none** | hidden |
| `chore(deps):` / `chore(deps-dev):` (dependabot) | **none** | hidden |

### Rules for agents preparing PRs

1. **Always use conventional commits** (`feat:`, `fix:`, `chore:`...). Release Please reads commit prefixes to decide bumps.
2. **Don't edit `package.json` version or `CHANGELOG.md`** in regular PRs — Release Please owns those.
3. **Don't merge the release PR together with feature PRs** — it must be the last to merge in a release cycle.
4. **PR title should keep the commit prefix** (squash merges — ensure the final merged commit stays conventional).
5. **Never commit skill state** — `.superpowers/` and `.claude/` are local per-session tool state. Prefer `git add <file>` over `git add -A`. Already added to `.gitignore` in this repo.
6. **Dependency bumps on `@opencanoetiming/timing-design-system`** are a separate `chore:` commit, not bundled with feature work.

### Rebuild versioning (maintainer decision 2026-10-18)

During the rebuild, the Release Please PR on `main` is left **unmerged**: no 1.x release is cut from rebuild code (any `feat:` on `main` would otherwise propose 1.6.0). When milestone M6 Release 1.0 closes, the rebuild ships as 2.0.0, with this footer on the closing commit:

```
Release-As: 2.0.0
```

Venue fixes in the meantime go to `legacy/2026`.

### Installing packages locally

`@opencanoetiming/*` packages come from GitHub Packages and need a token with `read:packages`. Run `gh auth refresh -s read:packages` once, then install with `NODE_AUTH_TOKEN=$(gh auth token) npm ci`. CI uses the repository secret `NODE_AUTH_TOKEN` in the `build` and `e2e` jobs.
