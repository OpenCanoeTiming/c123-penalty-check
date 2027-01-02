# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [2.0.0](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.6.0...v2.0.0) (2027-01-02)


### ⚠ BREAKING CHANGES

* **live:** the tablet needs c123-server 2.x. It does not work with the legacy server 0.12.x; with that one stay on v1.6.0.

### Features

* Delete clears a penalty again (value null, pending and confirmed like a correction) ([#228](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/228)) ([5082a1b](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/5082a1b26722f92850c0acae3f860783f8f60cec))
* **gate-groups:** gate groups belong to the course ([#243](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/243)) ([a0947fd](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/a0947fdaf66efe8e508998e9fde04ff83c0649f2))
* **gate-groups:** gate groups from the course's sectors ([#244](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/244)) ([c4ea7e0](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/c4ea7e01c59d96fa839d5ed8ef09c3c791f4f359))
* **grid:** write states and read-only rows ([#197](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/197)) ([0fe465b](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/0fe465b52acdd727c80afb7dd7d2d01e775c9ba0))
* injected Clock and tier-3 fixture harness ([#170](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/170)) ([#202](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/202)) ([cafde24](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/cafde2421272dbe15e3741d9538f6b0ef529f65a))
* **live:** fixture specs in CI, retire the mock server ([#191](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/191)) ([#216](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/216)) ([d6fe4df](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/d6fe4df378d615585df285e335fefec9c9398f8e))
* **live:** the tablet runs on the new server ([#189](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/189)) ([4d4cc88](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/4d4cc88c0b679e65b1b1934e3366dbd96a3db37a))
* **scripts:** take the replay speed of the real-race check from --speed ([#274](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/274)) ([fccd30e](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/fccd30e9e5391dfc6092cae604281a743f08ab20))
* show why a refused penalty entry did nothing, next to the cell ([#273](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/273)) ([55aa5b3](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/55aa5b3acc1403781a19c5f640e2b06d8d7015a7))
* **store:** entity store with hydration and per-field deltas ([#200](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/200)) ([14307cd](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/14307cd2698ca38fff2bb0f2a00e5c28db3e568e))
* **store:** gate checks, flags and write requests ([#204](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/204)) ([a961966](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/a9619663f32a10ea922416470f117f6fe2668af2))
* **store:** removals, scope replace and event change ([#207](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/207)) ([004560c](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/004560c712f9df1fdc5013395aba741b1b3293e2))
* **tablet:** show the age of the data in the header during an outage ([#246](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/246)) ([0dfc41c](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/0dfc41cc42ecc7063a57d2cc37ab192a9b65ced6))
* **transport:** REST hydration, /ws handshake, liveness and error codes ([#206](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/206)) ([648fae7](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/648fae7c5b84cbf98f30a52df8c92a9bc549bddd))
* **view:** checks and flags on the server's state ([#185](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/185)) ([#210](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/210)) ([305707a](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/305707a76267c870e9fbb009fac3e09a69cade86))
* **view:** fill the grid rows from the store ([#196](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/196)) ([#208](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/208)) ([1c6de03](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/1c6de0346a50ba6090154f9df6e9dedd1c103c37))
* **view:** walking skeleton of the race list and Phase choice ([#181](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/181)) ([#205](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/205)) ([0c65a75](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/0c65a75bd9c89857a5632062d8790615219f3425))
* **view:** write confirmation, four statuses in the view-model and the list ([#187](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/187)) ([#211](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/211)) ([0692721](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/06927210443639d544254950b321e8404d374f93))
* **write:** penalty command, who may be written, waiting corrections, write tracking ([#186](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/186)) ([#209](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/209)) ([6bd9325](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/6bd932522a92aba9078eb06091750874eb541a99))


### Bug Fixes

* check live frames and hydration bodies at the boundary; contract 0.6.0 ([#237](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/237)) ([09e7d84](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/09e7d843f1000e1d4289fbe32ed8f9113634b8c2))
* discovery always ends, probe timeout covers the body ([#238](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/238)) ([7f48197](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/7f481976cc2e64b5029fe025658a904b1f453e78))
* **discovery:** scan only the page's own subnet ([#259](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/259)) ([46bbe26](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/46bbe26b569d674a21685d47dfda1bf13f38ca1d))
* footer shows the real version; failed gate checks are listed for the judge ([#233](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/233)) ([c450c43](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/c450c43578f48a57785c4dd25fc6b035c463238d))
* **grid:** key the context menu and keyboard focus by attempt, not row index ([#232](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/232)) ([ad6b7d8](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/ad6b7d803a5ff1f7cfc3e2c12347fe23b0fd6557))
* **grid:** verify the active gate group first when sections overlap ([#253](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/253)) ([4aea0a8](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/4aea0a863d5ef0d5c280b46dccc3ae4f7ee8e8c8))
* restore the unreached-server screen and the empty penalty of a clean run ([#225](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/225)) ([ff8f41f](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/ff8f41f10d85a3bbe784df5ff261098511ed3a65))
* **settings:** Test Connection probes the typed address ([#254](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/254)) ([c29de56](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/c29de5621be320fce3db6c6ee6904cf6c936f968))
* **settings:** Test Connection tells the legacy server by its read route ([#257](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/257)) ([f5f6553](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/f5f65530fa53fb92871e23ea230419f8e25bde73))
* **shell:** results grid mounts once per race selection ([#245](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/245)) ([f8aa072](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/f8aa0721544515c9110e1dde9313e8b69d828863))
* **transport:** re-hydrate on event.changed to another event ([#224](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/224)) ([4903618](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/4903618f08bc7211981e1156f6a86c6c5c011fc0))
* **view:** age a pending write from its receipt, not submittedAt ([#215](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/215)) ([0a75450](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/0a75450c9d988c57b1cfa6eeeb02fdad92d20703))
* **view:** bind a flag's idempotency key to the flag it was made for ([#249](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/249)) ([e7517bf](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/e7517bf1ebdd5218b950a8f3e6ed87681f389617))


### Performance Improvements

* PenaltyCell memo works - own value and row key, own file ([#239](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/239)) ([6c3743b](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/6c3743bbc7d284b0019c080532f7d9c6e47d6eed))


### Documentation

* compatibility of the first release on the new line ([#250](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/250)) ([f6af25d](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/f6af25dbce3b20bbaf00ea8916fce0c0c9dc701e))

## [1.6.0](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.5.2...v1.6.0) (2026-11-08)


### Features

* move header, empty state, check progress and flag dialog to DS 1.0 ([0353472](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/03534726f7edd57fc0217af0d3cf0e06e0466c02)), closes [#172](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/172)
* move settings to DS 1.0 Modal and Tabs ([d1c66e4](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/d1c66e40a932bd9ac8c52f3de0d9b82660c88e10)), closes [#172](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/172)
* open the gate-group editor in the DS 1.0 Modal ([ace09d4](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/ace09d49cad9b32397e3abbdd0798316ae6d0562)), closes [#172](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/172)
* pin the flag dialog error in the DS 1.1 Modal message slot ([967f6c6](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/967f6c6428574e680966351ba5506c9e54defd70))
* render empty states with the DS 1.1 EmptyState ([1a52bd6](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/1a52bd643e668c5a89456d3c92f0823a023a32f7))


### Bug Fixes

* give empty states free height to centre in ([836f74b](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/836f74b651db65e20af69ceeb7880d275176ef0d))
* stop nesting two banner landmarks in the layout ([2270faa](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/2270faa523c20670dd05d090bd71141c6231d140)), closes [#172](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/172)

## [1.5.2](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.5.1...v1.5.2) (2026-09-25)


### Bug Fixes

* distinguish unloaded races in the race switcher indicator ([#146](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/146)) ([dd6812a](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/dd6812a6b92fc7663f9b8c28f69cb6cf064936a7)), closes [#131](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/131)

## [1.5.1](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.5.0...v1.5.1) (2026-09-25)


### Bug Fixes

* complete server discovery under React StrictMode ([#144](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/144)) ([b9b329d](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/b9b329db256816b5a4e814e5b35dc62099a24f5a))

## [1.5.0](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.5...v1.5.0) (2026-09-23)


### Features

* advanced penalty checks workflow ([#129](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/129)) ([93419a7](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/93419a73dc8325ad22cf24d4220d50ed90b8a16f))

## [1.4.5](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.4...v1.4.5) (2026-08-02)


### Bug Fixes

* preserve TLS when deriving REST URLs from WebSocket URL ([#127](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/127)) ([f84864a](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/f84864a8d0fc38e3e77223d5ee37b38db368121f))

## [1.4.4](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.3...v1.4.4) (2026-06-07)


### Bug Fixes

* divide REST result times by 1000 (ms), not 100 (cs) ([#99](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/99)) ([ed2d548](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/ed2d54849fed809a8127832a511a6f71584007ef)), closes [#98](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/98)
* unify in-app name to C123 Penalty Check ([#102](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/102)) ([e7a6f8c](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/e7a6f8c431bc8c94c9ddd8202d34fb46eb766dbe)), closes [#101](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/101)

## [1.4.3](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.2...v1.4.3) (2026-06-07)


### Continuous Integration

* grant packages:read to release bundle job ([#95](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/95)) ([320e6a3](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/320e6a32fdc4744cc6cd77c0e850bbfef338f49e))

## [1.4.2](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.1...v1.4.2) (2026-06-07)


### Continuous Integration

* attach built dist bundle as asset to GitHub releases ([#93](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/93)) ([65bde29](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/65bde299ffaeac48a0bcb2a46ffd63afcc7e2e52)), closes [#92](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/92)

## [1.4.1](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.4.0...v1.4.1) (2026-05-04)


### Bug Fixes

* correct useMemo dependency for React Compiler compatibility ([837159e](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/837159e8dea891f0b7292ff69e3bb90a9322ec68))
* suppress set-state-in-effect lint errors for intentional localStorage sync pattern ([5f7ff66](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/5f7ff660f23c844cba1a59eb25033247a071c816))

## [1.4.0](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.3.0...v1.4.0) (2026-04-21)


### Features

* pre-load race data from REST API ([#39](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/39)) ([#61](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/61)) ([b23d2cf](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/b23d2cfa6b8bb521dae25e5b8d02418bd3986b24))

## [1.3.0](https://github.com/OpenCanoeTiming/c123-penalty-check/compare/v1.2.0...v1.3.0) (2026-04-21)


### Features

* support multi-day events in race selector ([#58](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/58)) ([#59](https://github.com/OpenCanoeTiming/c123-penalty-check/issues/59)) ([fe6c888](https://github.com/OpenCanoeTiming/c123-penalty-check/commit/fe6c888fa8b78d87a170c5286111ccddb57c07cc))

## [1.0.0] - 2026-01-16

### Added

#### Core Features
- **Penalty Grid** - Real-time display of competitors and their gate penalties
  - Keyboard navigation (arrow keys, Tab, Home/End, PageUp/PageDown)
  - Keyboard input for penalties (0, 2, 5 keys)
  - Visual indicators for penalty states (clear/touch/miss)
  - Support for reverse gates (highlighted in purple)

- **Race Selector** - Quick switching between active races
  - Shows race status (running, finished, waiting)
  - Displays competitor count for each race
  - Auto-selects running race on connect
  - Persists selection to localStorage

- **Gate Grouping** - Configure gate groups for section controllers
  - Visual editor with quick range selection
  - Custom naming and color coding
  - Keyboard shortcuts (0-9) for quick switching
  - Filter grid to show only selected gates
  - Persists configuration per race

- **Protocol Check Tracking** - Track verified competitor protocols
  - Per-competitor, per-gate-group check state
  - Progress bar showing completion status
  - Persists to localStorage per race
  - Auto-resets when gate group changes

- **Competitor Actions** - DNS/DNF/CAP removal and manual timing
  - Context menu via 'D' key or mouse
  - Confirmation dialogs for destructive actions
  - Manual start/finish timing triggers

- **Settings Panel** - Comprehensive configuration
  - Server URL with validation and history
  - Connection test functionality
  - Display options (show/hide on-course competitors)
  - Keyboard shortcuts reference
  - Accessible via Ctrl+, shortcut

#### UI/UX
- Real-time WebSocket connection to c123-server
- Connection status indicator with latency
- Toast notifications for API feedback
- Empty states for disconnected/no-races/no-competitors
- Error boundary with fallback UI
- Animations and transitions (respects reduced-motion)
- Focus trap in modals for accessibility
- Touch device optimization (44px+ touch targets)
- Responsive layout

#### Developer Experience
- TypeScript with strict mode
- ESLint and Prettier configuration
- Design system integration (@opencanoetiming/timing-design-system)
- Optimized production bundle with vendor chunk splitting

### Technical Details
- Built with Vite + React 19 + TypeScript
- WebSocket with auto-reconnect (exponential backoff)
- REST API integration with retry logic
- Optimistic updates for penalty submission
- localStorage persistence for settings and state
- ARIA attributes for accessibility
- CSS Grid layout with sticky headers

### Documentation
- Comprehensive README with usage instructions
- Implementation plan (PLAN.md)
- Development log (DEVLOG.md)
- Project instructions for Claude Code (CLAUDE.md)

---

[1.0.0]: https://github.com/OpenCanoeTiming/c123-penalty-check/releases/tag/v1.0.0
