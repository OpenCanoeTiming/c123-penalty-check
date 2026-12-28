# C123 Penalty Check - Design Overview

This page describes the current design (c123-penalty-check 2.x with c123-server 2.x). How to install and use
the app is in the [README](README.md).

A web app for checking and correcting gate penalties at canoe slalom races timed with Canoe123. Built for
many hours of work on race day:

- large, readable cells and a clear active cell, also when tired
- keyboard and touch input, with as little clicking as possible
- always visible which competitor and which gate is being edited

---

## Architecture

A pure frontend (React + TypeScript). It talks only to **c123-server**, on the server's on-site contract (c123-server `docs/arch/CONTRACTS.md` §7):

```
c123-penalty-check (this project)
    │
    ├─► REST  http://server:27123/api/...   (hydration, then the writes below)
    ├─► WebSocket ws://server:27123/ws       (live updates, every message carries seq)
    │
    └─► writes
          - POST /api/attempts/{phaseId}/{bib}/penalty   (the one write to the timing data)
          - PUT/DELETE .../checks/{gate}, POST .../flags, POST /api/flags/{flagId}/resolution
```

A browser cannot talk to Canoe123 directly (TCP :27333); c123-server reads the timing data, sends the penalty and keeps the checks and flags.

**Principle:** the tablet shows what the server delivers and never interprets it: no gate-string parsing, no merge of sources, no finish detection, no staleness rule of its own.

---

## What the app does

### Data display

- The race list shows the event's races, with an optional "Only running" filter and the running race marked. Kayak Cross races are not listed.
- A grid of competitors: who will race, who is racing, who finished, and their gates.
- Updates as the server pushes them; the course's gates come from the server.

### Penalty editing

- Inline editing in the grid, with arrow-key navigation.
- Penalties 0 (clean), 2 (touch), 50 (missed); Delete empties the gate (not judged, which is not 0). A value is sent as soon as it is typed.
- `POST /api/attempts/{phaseId}/{bib}/penalty` with an `Idempotency-Key`; the correction is shown pending until the server reports it confirmed, mismatched or superseded.
- Only a finished, closed run of a single boat takes a write; a team boat is read-only.

### Protocol verification

- Per-gate checking against the paper protocol: `Space` toggles a gate between plain and verified; `Shift+Space` (or tapping a section's boundary handle) verifies every gate of the section.
- Four cell states, most prominent signal first: **flagged** > **stale** > **verified** > **plain**
  - **Stale** - the server marks a verified gate stale when its value has changed since the check (for example corrected in Canoe123); the tablet only shows it and re-verifies on the judge's command.
  - **Flagged** - an open review flag (a *podnět*) raised on a gate, with an optional suggested value and comment; stays visible even on a DNS/DNF/DSQ row.
- Checks are per event, stored on the server and broadcast live: a gate checked on one tablet appears checked on every tablet and survives a reload. A correction the judge sends also checks its gate.
- The right-click / long-press menu mirrors the keyboard: verify gate, verify section, add or resolve a flag.
- A progress indicator per race in the race switcher and a footer progress meter.

### Gate groups

- A controller who holds the paper protocol for a few gates works with a group of gates.
- A course with sectors gets its sector groups automatically; groups can be added, changed and removed in the app.
- Groups may overlap. A section is verified from the selected group when it holds the gate, otherwise from the first group that holds it; while a group is selected only its own section handle is drawn, and it checks exactly that group; in the bar above the gates a gate belongs to the first group that holds it, so an overlapping group may get no button of its own.

### Persistence

- The server address, theme, sort order, selected race and gate groups are kept in the tablet's localStorage ([docs/CONFIGURATION.md](docs/CONFIGURATION.md)).

---

## Communication with c123-server

What the tablet reads and writes, call by call: [docs/API.md](docs/API.md). The contract itself is c123-server `docs/arch/CONTRACTS.md` §2.9, §2.10 and §7; the definition of done is `CLIENT-OBLIGATIONS.md`, "c123-penalty-check". The types and schemas come from the pinned package `@opencanoetiming/c123-contract`.

---

## Technology

- **React** + TypeScript, **Vite**
- **@opencanoetiming/timing-design-system** for UI
- **WebSocket** `/ws` for real-time data, **fetch** for REST
- **@opencanoetiming/c123-contract** for the wire types
- **localStorage** for the tablet's own settings
