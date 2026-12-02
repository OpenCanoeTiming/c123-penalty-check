import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createFakeClock } from '../clock/fakeClock'
import type { StoreState } from '../store/store'
import { loadFixture } from './harness'
import { loadFixtureById, playFixture } from './FixtureSource'

// FixtureSource plays a fixture into the store on a Clock: the hydration step at once, each later step
// after its gap to the previous one, the gap waited for through the Clock (TEST-ARCHITECTURE §3.3 step 3, §5).

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-k1m-one-run.json')
const fixture = () => loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8')))
const FINISHER = 'K1M_BR1_6:3'

const gate5 = (s: StoreState | undefined) => {
  const gates = s?.attempts[FINISHER].gates
  return gates?.state === 'known' ? gates.value[4].penalty : undefined
}

describe('FixtureSource', () => {
  it('hydrates at once, then applies each step after its gap, through the Clock', () => {
    const clock = createFakeClock(1_000_000)
    const seen: StoreState[] = []
    playFixture(fixture(), clock, (state) => seen.push(state))
    expect(seen).toHaveLength(1)
    expect(seen[0].onCourse.attemptIds).toEqual([FINISHER])

    clock.advance(107_419)
    expect(seen).toHaveLength(1)
    clock.advance(1) // the finish
    expect(seen).toHaveLength(2)
    expect(seen[1].attempts[FINISHER].status).toMatchObject({ value: 'finished' })

    clock.advance(680) // the closure
    expect(seen.at(-1)?.onCourse.attemptIds).toEqual([])

    clock.advance(26_899)
    expect(gate5(seen.at(-1))).toBe(0)
    clock.advance(1) // the penalty changed after the closure
    expect(gate5(seen.at(-1))).toBe(2)
    expect(seen).toHaveLength(4)
  })

  it('stops: no step is applied after the returned stop is called', () => {
    const clock = createFakeClock(1_000_000)
    const seen: StoreState[] = []
    const stop = playFixture(fixture(), clock, (state) => seen.push(state))
    stop()
    clock.advance(200_000)
    expect(seen).toHaveLength(1)
  })

  it('loads a fixture by id, validated, and rejects an unknown id', async () => {
    expect((await loadFixtureById('slalom-k1m-one-run')).fixtureId).toBe('slalom-k1m-one-run')
    await expect(loadFixtureById('no-such-fixture')).rejects.toThrow(/no-such-fixture/)
  })
})
