import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { loadFixture } from './harness'
import { createStepper } from './stepper'

// The step loop the two §3.3 playbacks share (TEST-ARCHITECTURE §3.3 step 3): the harness advances the
// fake clock by `gapToNext`, the fixture source waits for it on its Clock; both then `apply` the step.

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-k1m-one-run.json')
const fixture = () => loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8')))
const FINISHER = 'K1M_BR1_6:3'

describe('fixture stepper', () => {
  it('starts from the hydration step and applies each delta in order, with the gap to it', () => {
    const s = createStepper(fixture())
    expect(s.state.asOfSeq).toBe(1040)
    expect(s.done).toBe(false)

    const seen: [number, string | undefined, string[]][] = []
    while (!s.done) {
      const gap = s.gapToNext
      const state = s.apply()
      const status = state.attempts[FINISHER].status
      seen.push([gap, status.state === 'known' ? status.value : undefined, state.onCourse.attemptIds])
    }
    expect(seen).toEqual([
      [107_420, 'finished', [FINISHER]],
      [680, 'finished', []],
      [26_900, 'finished', []],
    ])
  })

  it('throws when no step is left', () => {
    const s = createStepper(fixture())
    while (!s.done) s.apply()
    expect(() => s.apply()).toThrow(/no step left/)
    expect(() => s.gapToNext).toThrow(/no step left/)
  })
})
