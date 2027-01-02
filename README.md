# C123 Penalty Check

A tablet app for checking and correcting gate penalties at canoe slalom races timed with Canoe123. The people who check penalties compare what the timing system holds with the gate judges' paper sheets, gate by gate, mark what they have checked, flag what needs a second look, and correct a penalty when it is wrong. Built for many hours of work on race day: large, readable cells, a clear active cell, keyboard and touch input.

| Dark mode | Light mode |
|:---------:|:----------:|
| ![Dark](docs/screenshots/23-verification-states-dark.png) | ![Light](docs/screenshots/23-verification-states-light.png) |

> **Versions:** c123-penalty-check 2.x works with [c123-server](https://github.com/OpenCanoeTiming/c123-server) 2.x and speaks the on-site contract of the package `@opencanoetiming/c123-contract` 0.6.0 ([c123-server `docs/arch`](https://github.com/OpenCanoeTiming/c123-server/tree/main/docs/arch)). It does not work with the legacy server. The legacy line (penalty-check up to 1.6.0, tag `v1.6.0`, with c123-server 0.12.x) continues on the branch [`legacy/2026`](https://github.com/OpenCanoeTiming/c123-penalty-check/tree/legacy/2026), tag [`legacy-2026`](https://github.com/OpenCanoeTiming/c123-penalty-check/tree/legacy-2026), which stand at 1.5.2.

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

## Install

The c123-server installer does not install this app. Each release carries a ready zip of static files:

1. Download `c123-penalty-check-vX.Y.Z.zip` from the [Releases](https://github.com/OpenCanoeTiming/c123-penalty-check/releases) page (a 2.x release for c123-server 2.x).
2. Unpack it.
3. Serve the unpacked folder with any static web server on the venue network. The app needs no server of its own and no build.
4. Open the address of that web server on the tablet, with the address of c123-server added once: `http://<web-server>/?server=<laptop>:27123`, where `<laptop>` is the machine that runs c123-server. The app remembers it. Later changes: Settings (Ctrl+,), Server tab.

Without `?server=`, the app tries the last server it found, then searches (up to 10 s) only the /24 subnet of the address its page was opened from, and keeps what it finds. A page opened by a host name searches nothing; a page on localhost searches only the machine itself; a server in another subnet is not found. In those cases `?server=` is needed (on the tablet: the address in Settings). `?server=` is read only while no address has been saved on that tablet; once one is saved, correct it in Settings.

## Development

Needs Node.js 20.19 or newer (22.13 or newer on 22). `npm install` needs `NODE_AUTH_TOKEN` (a token with `read:packages`) for the packages on GitHub Packages.

```bash
npm install
npm run dev
```

The app runs at http://localhost:5173.

**With c123-server.** In c123-server, `node scripts/dev-env.mjs --recording <id> [--speed N]` replays a recording and starts the on-site process; it prints the server's address. It needs the private recordings; without them use the fixture below. Stop it with `node scripts/dev-env.mjs --down`. Then `npm run dev` here and enter `<host>:<port>` of that address (without `http://`) in Settings, Server.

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

**Races.** The race list shows the event's races; "Only running" narrows it. A Kayak Cross race is not listed. A team boat is shown but read-only: correct it in Canoe123.

**Penalties.** A value is sent to the timing data as soon as it is typed; there is no confirm step and Escape does not take it back. A wrong entry is undone by entering the right value or Delete. `0` is a clean gate, Delete empties the gate (not judged), which is not `0`. Only a finished, closed run takes a correction. Pending, refused and unanswered corrections are listed under the indicator in the footer (Corrections: Send again, Dismiss, Withdraw). For a row that takes no correction (run still open, not finished, team boat), a double tap or a penalty key shows the reason for 3 s under the cell; a long press shows it in the menu.

**Checking.** A checked gate is shared through the server, so every tablet sees it. A correction you send also marks its gate as checked, and a Delete removes the check.

**Settings** (Ctrl+,) are kept in the tablet's browser: the server address, the theme (auto, light, dark) and the sort order of the grid (start order, bib, results). **Gate groups** split the course into sections, so one person can check one part of it. They belong to the course within the event, so both runs on one course share them, and a course with sectors gets its sector groups automatically (Settings, Display, Edit Gate Groups; "From Course Sectors" adds missing ones). Tap a group in the bar above the gate numbers to show only its gates, tap it again for all. The shortcuts (the Settings dialog lists all but the checking ones):

| Input | Action |
|-------|--------|
| `0`, `2`, `5` | Set penalty 0, 2 or 50 in the active cell (`5` is sent after 300 ms unless `0` follows) |
| Delete / Backspace | Empty the gate (not judged, not 0) |
| Space | Check or uncheck the gate |
| Shift+Space | Check every gate of the section (the selected group if it holds the gate, else the first group that does); only gates you can see are marked |
| Section handle | While a group is selected, the only handle, at its last gate: checks exactly that group. With no group selected, a handle ends every group and checks that group; where two groups end at the same gate there is one handle, which checks the first |
| Arrow keys, Tab, Shift+Tab | Move between cells |
| Home / End | First / last gate in the row (with Ctrl: first / last row) |
| Page Up / Page Down | Ten rows up / down |
| Escape | Close a dialog or menu |
| Ctrl+, | Open Settings |
| Tap 2×, 3×, 4× | Set 0, 2, 50 |
| Long press or right-click | Open the menu (0, 2, 50, Delete, verify gate, verify section, flag) |

More: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Documentation

- [docs/API.md](docs/API.md) - what the app reads from and writes to the server
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md) - settings and deployment examples
- [docs/TESTING.md](docs/TESTING.md) - tests
- [PROJECT.md](PROJECT.md) - why the app exists and how it is designed

## License

[MIT](LICENSE)

The release zip also carries `THIRD-PARTY-NOTICES` and the full text of the SIL Open Font License for the bundled fonts (`LICENSES/`).
