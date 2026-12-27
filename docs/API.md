# Server API used by the tablet

The tablet talks only to c123-server, on the on-site contract. The contract is normative and lives in
c123-server `docs/arch` (`CONTRACTS.md` §2.9, §2.10 and §7); this page lists what the tablet calls, in the 2.x line, and
points there, it does not restate the contract. The types and the three JSON schemas come from the pinned
package `@opencanoetiming/c123-contract`.

## Reading

| What | Call | Code |
|------|------|------|
| Hydration | `GET /api/events/current`, `/api/classes/{classId}/phases`, `/entries`, `/standings`, `/api/oncourse`, `/api/phases/{phaseId}/attempts`, `/api/phases/{phaseId}/checks` | `src/transport/transport.ts` |
| Live updates | WebSocket `/ws`, every message carries `seq` | `src/transport/transport.ts`, `src/store/store.ts` |
| Finding the server | `GET /api/discover` (probe of a typed, remembered or scanned address; answers `service: "c123-server"`) | `src/services/discovery-client.ts` |
| A write's state | `GET /api/writes/{writeId}` (and `write.updated` on `/ws`) | `src/write/tracker.ts` |

`404 event-not-found` on `/api/events/current` is "no event configured yet". Every error is told apart by
`error.code` only.

## Writing

| Command | Call | Code |
|---------|------|------|
| Penalty (0, 2, 50, or `null` to clear the gate) on a finished, closed run | `POST /api/attempts/{phaseId}/{bib}/penalty`, body `{ gate, value }`, with an `Idempotency-Key` | `src/commands/penalty.ts` |
| Check a gate, or re-verify it | `PUT /api/attempts/{phaseId}/{bib}/checks/{gate}` | `src/commands/checks.ts` |
| Remove a check | `DELETE /api/attempts/{phaseId}/{bib}/checks/{gate}` | `src/commands/checks.ts` |
| Raise a flag | `POST /api/attempts/{phaseId}/{bib}/flags`, with an `Idempotency-Key` | `src/commands/flags.ts` |
| Resolve a flag | `POST /api/flags/{flagId}/resolution` | `src/commands/flags.ts` |

The penalty is the only write to the timing data. A clear (`value: null`, the Delete key or the menu entry) is the same write: the same route, key and refusals; the key is always present, and `null` is not `0`. When the server accepts the judge's own correction the tablet also checks that gate for every tablet; accepting a clear removes the gate's check. The tablet offers no status or mark write and keeps no
channel to Canoe123. The grid shows the server's value, a correction is marked pending until the server
reports it confirmed, mismatched or superseded (`src/view/writes.ts`).

## Without a server

`?source=fixture&fixture=<id>` plays `tests/fixtures/synthetic/<id>.json` through the same store; commands
send nothing there.

## See also

- [README.md](../README.md)
- [TESTING.md](./TESTING.md)
- c123-server `docs/arch/CLIENT-OBLIGATIONS.md`, section "c123-penalty-check"
