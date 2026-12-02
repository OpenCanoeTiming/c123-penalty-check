# C123-PENALTY-CHECK - Project Overview

Web application with highly optimized UX for penalty verification and correction in canoe slalom races timed with Canoe123 system.

## Motivation

Reimplementation of the existing C123 terminal. Reasons:

- **Ergonomics for all-day work** - the app is used for many hours during race days
- **Clarity** - original terminal is small and unclear, especially when tired
- **Readability** - sufficient font size and element sizing, clear visual state differentiation
- **Error reduction** - clear indication of active cell, action confirmations
- **Operator comfort** - minimized clicking, efficient keyboard shortcuts

---

## Architecture

The application runs as a **pure frontend solution** (React + TypeScript) and communicates with **c123-server** as backend, on the server's on-site contract (c123-server `docs/arch/CONTRACTS.md` §7):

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

**Why c123-server?**
- Browser cannot communicate directly with C123 (TCP:27333)
- c123-server reads and interprets the upstream data, sends the penalty and keeps the checks and flags
- Shared infrastructure with the scoreboard

**Principle:** the tablet shows what the server delivers and never interprets it: no gate-string parsing, no merge of sources, no finish detection, no staleness rule of its own.

---

## Main Requirements

### Data Display

- Display active races based on state (Schedule), indication of active race
- Competitor grid showing: who will race, who is racing, who finished, penalty status
- Updates as the server pushes them; the course's gates come from the server

### Penalty Editing

- Efficient "inline" editing in penalty table
- Arrow key navigation, keyboard control
- Input without unnecessary clicking
- Penalties match race type (0 = clean, 2 = touch, 50 = missed)
- Very clear navigation - always see which competitor and which gate being edited
- **Submission:** `POST /api/attempts/{phaseId}/{bib}/penalty` with an `Idempotency-Key`; the correction is shown pending until the server confirms it (confirmed, mismatched or superseded). Only a finished, closed run of a single boat takes a write; a team boat and Kayak Cross are read-only

### Protocol Verification

- Per-gate verification against the paper protocol - `Space` toggles a gate between plain and verified; `Shift+Space` (or tapping a section's boundary handle) verifies every gate in its group at once
- Four cell states, most prominent signal first: **flagged** > **stale** > **verified** > **plain**
  - **Stale** - the server marks a verified gate stale when its value has changed since the check (e.g. corrected in Canoe123); the tablet only shows it and re-verifies on the judge's command
  - **Flagged** - an open review flag (a *podnět*) raised on a gate, with an optional suggested value and comment; stays visible even on a DNS/DNF/DSQ row, since a flag is often the dispute over the removal itself
- Verification state is per-event, stored server-side and broadcast live over WebSocket - a gate verified on one tablet appears verified on every other tablet and survives a page reload
- Right-click / long-press context menu mirrors the keyboard: verify gate, verify section, add or resolve a flag
- Per-race progress indicator in the race switcher and a footer progress meter for the selected race
- Gate grouping capability:
  - Controller receives paper protocol for only a few gates
  - Default groups based on C123 course segment settings
  - Ability to redefine in application
  - Support for overlapping segments (e.g., judge 1: gates 1-4, judge 2: gates 5-8, helper: gates 4-6)

### Persistence

- Settings in localStorage
- Server address, selected race, gate group configuration

---

## Communication with c123-server

What the tablet reads and writes, call by call: [docs/API.md](docs/API.md). The contract itself is c123-server `docs/arch/CONTRACTS.md` §2.9, §2.10 and §7; the definition of done is `CLIENT-OBLIGATIONS.md`, "c123-penalty-check". The types and schemas come from the pinned package `@opencanoetiming/c123-contract`.

---

## Sources and Documents

| Source | Purpose |
|--------|---------|
| `../c123-server/docs/arch/` | the contract, decisions and test architecture (normative) |
| `../timing-design-system/` | UI components and tokens |
| `./resources-private/` | Original implementation (READONLY, do not mention in code) |

---

## Technology

- **React** + TypeScript
- **Vite** as build tool
- **@opencanoetiming/timing-design-system** for UI
- **localStorage** for persistence
- **WebSocket** `/ws` for real-time data, **fetch** for REST
- **@opencanoetiming/c123-contract** for the wire types

---

## Differences from Scoreboard

| Aspect | c123-scoreboard | c123-penalty-check |
|--------|-----------------|--------------|
| Purpose | Results display | Penalty entry |
| Data direction | Read only | Read + write |
| Interaction | Passive | Active (editing) |
| API | WebSocket only | WebSocket + REST |
| Main data | Results, on-course set | Attempts with their gates |
