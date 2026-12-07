# C123 Penalty Check

A tablet app for checking and correcting gate penalties at canoe slalom races timed with Canoe123. The people who check penalties compare what the timing system holds with the gate judges' paper sheets, gate by gate, mark what they have checked, flag what needs a second look, and correct a penalty when it is wrong. Built for many hours of work on race day: large, readable cells, a clear active cell, keyboard and touch input.

| Dark mode | Light mode |
|:---------:|:----------:|
| ![Dark](docs/screenshots/23-verification-states-dark.png) | ![Light](docs/screenshots/23-verification-states-light.png) |

> **Status: work in progress.** `main` is the app rebuilt on the server's on-site contract and has not been released yet; it needs the server from c123-server `main`. Venues use the previous, race-proven line (tag [`legacy-2026`](https://github.com/OpenCanoeTiming/c123-penalty-check/tree/legacy-2026) = v1.5.2, branch `legacy/2026`; the releases up to v1.6.0 are all of that line) until the new line is released for the spring 2027 season. Progress: [milestones](https://github.com/OpenCanoeTiming/c123-penalty-check/milestones). Contract: [c123-server `docs/arch`](https://github.com/OpenCanoeTiming/c123-server/tree/main/docs/arch).

## How it fits with the other projects

[OpenCanoeTiming](https://github.com/OpenCanoeTiming) is a set of open-source tools that work alongside Canoe123, the timing software used at canoe slalom races in Czechia.

```text
Canoe123 (timing software on the timing PC)
   │  live TCP feed + XML results file
   ▼
c123-server              venue laptop: the single source of truth for the clients
   ├──► c123-scoreboard      big screens and LED walls at the venue
   ├──► c123-penalty-check   tablets for checking and correcting gate penalties
   └──► c123-live-mini       public live results on the internet

timing-design-system     shared styles for the server's admin page, penalty-check and the XML tools
c123-xml-tools           standalone browser tools for Canoe123 XML files
```

## How it works with the server

The app reads attempts, gates, results and the on-course set from [c123-server](https://github.com/OpenCanoeTiming/c123-server) (REST, then the `/ws` WebSocket) and shows them; it never interprets them. Its one write to the timing data is a penalty of 0, 2 or 50, or a clear of the gate (`null`), on a finished, closed run. Checks and flags are kept by the server, so every tablet sees the same state. Details: [docs/API.md](docs/API.md).

## Development

Needs Node.js 20 or newer. `npm install` needs `NODE_AUTH_TOKEN` (a token with `read:packages`) for the packages on GitHub Packages.

```bash
npm install
npm run dev
```

The app runs at http://localhost:5173.

**With c123-server.** In c123-server, `node scripts/dev-env.mjs --recording <id> [--speed N]` replays a recording and starts the on-site process; it prints the server's address. Stop it with `node scripts/dev-env.mjs --down`. Then `npm run dev` here and enter `<host>:<port>` of that address (without `http://`) in Settings, Server.

**Without a server.** `http://localhost:5173/?source=fixture&fixture=slalom-k1m-populated-grid` plays a synthetic fixture from `tests/fixtures/synthetic/`; commands send nothing there.

**Against a real race.** `npm run check:race` (local) compares the grid with the server's reads on a replayed recording and round-trips a correction. It needs a recording, which is not public; usage is at the top of [`scripts/race-check.mjs`](scripts/race-check.mjs).

```bash
npm run build        # production build into dist/
npm run preview      # serve the production build
npm test             # unit tests
npm run test:e2e     # Playwright tests
npm run lint
```

## Using it

**Settings** (Ctrl+,) are kept in the tablet's browser: the server address (default `ws://localhost:27123/ws`), the theme (auto, light, dark) and the sort order of the grid. **Gate groups** split the course into segments, so one person can check one part of it; they are kept per race. The Settings dialog lists the shortcuts:

| Input | Action |
|-------|--------|
| `0`, `2`, `5` | Set penalty 0, 2 or 50 in the active cell |
| Delete / Backspace | Remove the penalty: the gate is empty again, which is not 0 |
| Arrow keys, Tab, Shift+Tab | Move between cells |
| Home / End | First / last gate in the row (with Ctrl: first / last row) |
| Page Up / Page Down | Ten rows up / down |
| Enter / Escape | Confirm / cancel; Escape also closes a dialog |
| Tap 2×, 3×, 4× | Set 0, 2, 50 |
| Long press or right-click | Open the menu (0, 2, 50, Delete, check, flag) |

More: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Documentation

- [docs/API.md](docs/API.md) - what the app reads from and writes to the server
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md) - settings and deployment examples
- [docs/TESTING.md](docs/TESTING.md) - tests
- [PROJECT.md](PROJECT.md) - why the app exists and how it is designed

## Where this is going

The first release of the new line is meant for the spring 2027 season; venues then move from the legacy releases to it. Later work follows what race days show.

## License

[MIT](LICENSE)
