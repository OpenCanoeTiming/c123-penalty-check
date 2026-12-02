# C123 Penalty Check

Web application for penalty verification and correction in canoe slalom timing with Canoe123 system.

| Dark Mode | Light Mode |
|:---------:|:----------:|
| ![Dark](docs/screenshots/23-verification-states-dark.png) | ![Light](docs/screenshots/23-verification-states-light.png) |

## Overview

C123 Penalty Check is a React-based web application designed for ergonomic penalty verification during canoe slalom competitions. It connects to c123-server, which bridges communication with the Canoe123 timing system, on the server's on-site contract (c123-server `docs/arch/CONTRACTS.md` §7).

### Key Features

- **Real-time updates** via WebSocket connection
- **Keyboard-driven interface** for efficient data entry
- **Gate grouping** for segment-based penalty verification
- **Protocol checking** to track verification progress
- **Touch-friendly UI** with accessibility support

## Architecture

```mermaid
graph LR
    PC[c123-penalty-check]
    SRV[c123-server :27123]

    SRV -->|"REST reads, then<br/>WebSocket /ws"| PC
    PC -->|"one penalty write,<br/>checks and flags"| SRV
```

The server reads Attempts, gates, results and the on-course set from Canoe123 and delivers them in the
contract's shapes; the tablet shows them and never interprets them. The one write to the timing data is a
penalty of 0, 2 or 50 on a finished, closed run. Checks and flags are kept by the server, so every tablet
sees them. See [docs/API.md](docs/API.md).

## Prerequisites

- Node.js 20+
- Running c123-server instance (see [c123-server](../c123-server/))
- Canoe123 timing software (connected to c123-server)

## Installation

```bash
npm install
```

## Development

```bash
# Start development server
npm run dev
```

The app runs at `http://localhost:5173` by default.

### With c123-server

In `../c123-server`, `node scripts/dev-env.mjs --recording <id> [--speed N]` replays a recording and starts
the on-site process; it prints the server's address. Stop it with `node scripts/dev-env.mjs --down`. Then
`npm run dev` here and enter `<host>:<port>` of that address (without `http://`) in Settings, Server.

### Without a server

`http://localhost:5173/?source=fixture&fixture=slalom-k1m-populated-grid` plays a synthetic fixture from
`tests/fixtures/synthetic/`; commands send nothing there.

### Against a real race

`npm run check:race` (tier 4, local) compares the grid with the server's reads on a replayed recording and
round-trips a correction. Setup: [CLAUDE.md](CLAUDE.md), "Real-race check".

## Build

```bash
# Production build
npm run build

# Preview production build
npm run preview
```

Output is in the `dist/` directory.

## Keyboard Shortcuts

### Navigation
| Key | Action |
|-----|--------|
| Arrow keys | Navigate grid cells |
| Tab / Shift+Tab | Move left/right |
| Home / End | First / last column |
| Ctrl+Home / End | First / last row |
| Page Up / Down | Jump 10 rows |

### Penalty Entry
| Key | Action |
|-----|--------|
| 0 | Clear (0 penalty) |
| 2 | Touch (2 seconds) |
| 5 or 50 | Missed gate (50 seconds) |
| Delete / Backspace | Clear penalty |
| Enter | Confirm edit |
| Escape | Cancel edit |

### Application
| Key | Action |
|-----|--------|
| 0 | Show all gates (when not in cell) |
| 1-9 | Switch gate groups |
| Ctrl+, | Open settings |
| D | Competitor actions menu |
| ? or F1 | Show keyboard help |

## Configuration

Settings are stored in localStorage. Configure via Settings panel (Ctrl+,):

- **Server URL**: server address (default: `ws://localhost:27123/ws`)
- **Display options**: Theme (auto/light/dark), show start times
- **Gate groups**: Custom gate groupings for segment-based verification

## Project Structure

```
src/
├── components/   # presentation: ResultsGrid, RaceSelector, FlagDialog, CheckProgress, Settings, ...
├── shell/        # TabletShell: renders a TabletView, calls TabletActions
├── view/         # view-model: the store's state as rows, races, checks, flags, write states
├── store/        # entity store: hydration and per-field deltas
├── transport/    # REST hydration, /ws handshake, liveness, error codes
├── commands/     # penalty, check and flag requests
├── write/        # tracking of a correction until the server resolves it
├── fixture/      # fixture source and stepper (?source=fixture)
├── live/         # LiveTablet: the transport mounted on the shell
├── clock/        # Clock, production and fake: the only place that calls real timers
├── hooks/  services/  types/  utils/  styles/
tests/            # Playwright specs and synthetic fixtures
scripts/          # race-check.mjs (tier 4), take-screenshots.mjs
```

## Related Projects

- [c123-server](https://github.com/OpenCanoeTiming/c123-server) - WebSocket bridge to Canoe123
- [c123-scoreboard](https://github.com/OpenCanoeTiming/c123-scoreboard) - Live results display
- [timing-design-system](https://github.com/OpenCanoeTiming/timing-design-system) - UI components
- [c123-protocol-docs](https://github.com/OpenCanoeTiming/c123-protocol-docs) - Protocol documentation

## License

MIT License - see [LICENSE](LICENSE) for details.

---

Part of [OpenCanoeTiming](https://github.com/OpenCanoeTiming) project.
