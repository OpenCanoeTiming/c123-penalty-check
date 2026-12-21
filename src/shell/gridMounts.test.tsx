import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { useEffect } from 'react'
import type { Course, WsMessage } from '@opencanoetiming/c123-contract'
import { loadFixture, type Fixture } from '../fixture/harness'
import { createStepper } from '../fixture/stepper'
import type { Settings } from '../hooks/useSettings'
import { applyMessage, type StoreState } from '../store/store'
import { TabletProvider } from '../view/TabletProvider'
import type { StoreSource } from '../view/useTabletView'

// The results grid mounts once per race selection: later data updates rows in place and nothing open in
// the grid is lost (c123-penalty-check#174). The mounts are counted through a wrapper around the real grid.

const mounts = vi.hoisted(() => ({ count: 0 }))
vi.mock('../components/ResultsGrid', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/ResultsGrid')>()
  const Counted = (props: React.ComponentProps<typeof original.ResultsGrid>) => {
    useEffect(() => {
      mounts.count++
    }, [])
    return <original.ResultsGrid {...props} />
  }
  return { ...original, ResultsGrid: Counted }
})

HTMLElement.prototype.scrollBy = HTMLElement.prototype.scrollBy || vi.fn()

const FIXTURE = resolve(process.cwd(), 'tests/fixtures/synthetic/slalom-k1m-check-stale-reverified.json')
const PHASE = 'K1M_BR1_6'
const settings: Settings = { serverUrl: 'ws://localhost:27123/ws', serverHistory: [], theme: 'auto', sortBy: 'startOrder' }

let fixture: Fixture
let emit: (state: StoreState) => void
let state: StoreState
let apply: () => void

beforeEach(() => {
  localStorage.clear()
  mounts.count = 0
  fixture = loadFixture(JSON.parse(readFileSync(FIXTURE, 'utf8')))
  const stepper = createStepper(fixture)
  state = stepper.state
  apply = () => emit((state = stepper.apply()))
})
afterEach(() => localStorage.clear())

const source: StoreSource = (onState) => {
  emit = (next) => act(() => onState(next))
  onState(state)
  return () => {}
}
const mount = () =>
  render(<TabletProvider source={source} settings={settings} onSettingsChange={() => {}} onTestConnection={() => {}} />)
const select = () => screen.getByRole('combobox', { name: 'Select race' }) as HTMLSelectElement
const push = (msg: WsMessage) => emit((state = applyMessage(state, msg)))

describe('the results grid mounts once per race selection', () => {
  it('keeps one mount through selection, deltas of an attempt and of checks, and a course with one gate more', () => {
    mount()
    fireEvent.change(select(), { target: { value: PHASE } })
    expect(screen.getByRole('grid')).toBeTruthy()
    expect(mounts.count).toBe(1)

    for (let i = 0; i < 9; i++) apply() // attempt updates and check.updated, to the end of the fixture
    const course = Object.values(state.courses)[0] as Course
    const gates = course.gates.state === 'known' ? course.gates.value : []
    push({
      seq: 9001,
      type: 'course.updated',
      course: { ...course, gates: { ...course.gates, value: [...gates, { number: gates.length + 1, kind: 'downstream' }] } },
    } as WsMessage)

    expect(screen.getAllByRole('columnheader', { name: /^Gate/ })).toHaveLength(gates.length + 1)
    expect(mounts.count).toBe(1)
  })

  it('leaves a penalty menu open when data for another row arrives', () => {
    mount()
    fireEvent.change(select(), { target: { value: PHASE } })
    fireEvent.contextMenu(screen.getAllByRole('gridcell')[0])
    expect(screen.getByRole('menu')).toBeTruthy()

    apply() // a check.updated
    apply()
    apply() // an attempt.updated on the shown row
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(mounts.count).toBe(1)
  })
})
