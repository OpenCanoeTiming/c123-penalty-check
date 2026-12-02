import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture, startHarness, type Harness } from '../fixture/harness'
import { selectTabletView } from './selectTabletView'
import { DEFAULT_TABLET_POLICY } from './tabletPolicy'

// Tier 3 through the harness (TEST-ARCHITECTURE §3.3): check progress on the server's checks and flags,
// by the client's own rules kept from today (#194 choice 15): the gates of finished rows without a mark,
// counted as verified only when the server says so; an open flag keeps a race from "done".
// CLIENT-OBLIGATIONS L217, L218.

const fixture = (name: string) =>
  loadFixture(JSON.parse(readFileSync(resolve(process.cwd(), `tests/fixtures/synthetic/${name}.json`), 'utf8')))
const harness = (name: string) => startHarness(fixture(name), { offsetMs: 1_234 })
const PHASE = 'K1M_BR1_6'
const view = (h: Harness) => selectTabletView(h.state, { judgeChoice: PHASE }, DEFAULT_TABLET_POLICY)
const steps = (h: Harness, n: number) => {
  for (let i = 0; i < n; i++) h.next()
}

// Bibs 1 and 2 have finished (6 gates each); bib 3 is on course, bib 4 not started, bib 5 has a mark.
const STALE = 'slalom-k1m-check-stale-reverified'
const RERUN = 'slalom-k1m-rerun-check-on-run-1'
const FLAG = 'slalom-k1m-flag-raised-resolved'

describe('check progress', () => {
  it('counts the gates of the finished rows without a mark, and the verified checks among them', () => {
    expect(view(harness(STALE)).progress).toEqual({ checked: 1, total: 12, openFlags: 0 })
  })

  it('gives every listed race its progress', () => {
    expect(view(harness(STALE)).races.map((r) => [r.id, r.progress])).toEqual([
      [PHASE, { checked: 1, total: 12, openFlags: 0 }],
    ])
  })

  it('counts a pushed check, keeps it while the server has not said stale, and drops it when it has', () => {
    const h = harness(STALE)
    steps(h, 2)
    expect(view(h).progress.checked).toBe(3)
    steps(h, 1) // gate 2 of bib 1 corrected, no check.updated yet
    expect(view(h).progress.checked).toBe(3)
    steps(h, 1) // pushed stale
    expect(view(h).progress.checked).toBe(2)
  })

  it('counts an open flag on a counted row, not a resolved one', () => {
    const h = harness(FLAG)
    expect(view(h).progress.openFlags).toBe(0)
    steps(h, 1)
    expect(view(h).progress.openFlags).toBe(1)
    steps(h, 1)
    expect(view(h).progress.openFlags).toBe(0)
  })

  it('counts only the presented run generation', () => {
    const h = harness(RERUN)
    expect(view(h).progress).toEqual({ checked: 1, total: 12, openFlags: 1 })
    steps(h, 2) // run 2 of bib 1 starts: its row is not finished, its run-1 check and flag are not presented
    expect(view(h).progress).toEqual({ checked: 0, total: 6, openFlags: 0 })
    h.runToEnd() // bib 1 finishes run 2 and gate 1 is checked
    expect(view(h).progress).toEqual({ checked: 1, total: 12, openFlags: 0 })
  })

  it('makes verification available once there is a store', () => {
    expect(view(harness(STALE)).verification).toEqual({ state: 'available' })
  })
})
