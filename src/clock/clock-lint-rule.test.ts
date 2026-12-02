import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

// TEST-ARCHITECTURE §5 / CLIENT-OBLIGATIONS L120: everywhere in src, time is read only through the
// injected Clock; src/clock is the only place that calls the real timers.

const eslint = new ESLint({ cwd: process.cwd() })
const TIMING_RULES = new Set(['no-restricted-globals', 'no-restricted-properties', 'no-restricted-syntax'])

const FOLDERS = [
  'store', 'fixture', 'transport', 'view', 'commands', 'write', 'shell', 'live',
  'components', 'hooks', 'services', 'types', 'utils', 'styles', '.',
]

const DIRECT_CALLS = [
  'Date.now()',
  'performance.now()',
  'setTimeout(() => {}, 1)',
  'setInterval(() => {}, 1)',
  'requestAnimationFrame(() => {})',
  'window.setTimeout(() => {}, 1)',
  'window.setInterval(() => {}, 1)',
  'globalThis.requestAnimationFrame(() => {})',
  'clearTimeout(1)',
  'clearInterval(1)',
  'cancelAnimationFrame(1)',
  'window.clearTimeout(1)',
  'AbortSignal.timeout(1)',
  'window.performance.now()',
  'globalThis.Date.now()',
  'new Date()',
]

const dir = (folder: string) => (folder === '.' ? 'src' : `src/${folder}`)

async function timingErrors(filePath: string, call: string): Promise<number> {
  const [result] = await eslint.lintText(`export const probe = () => ${call}\n`, { filePath })
  return result.messages.filter((m) => m.severity === 2 && m.ruleId !== null && TIMING_RULES.has(m.ruleId)).length
}

describe('lint rule: no direct timer calls in src outside src/clock', () => {
  for (const folder of FOLDERS) {
    it(`fails on every direct timer call in ${dir(folder)}`, { timeout: 60_000 }, async () => {
      for (const call of DIRECT_CALLS) {
        expect(await timingErrors(`${dir(folder)}/probe.ts`, call), call).toBeGreaterThan(0)
        expect(await timingErrors(`${dir(folder)}/probe.test.tsx`, call), `${call} in a test`).toBeGreaterThan(0)
      }
    })
  }

  it('allows them in src/clock', { timeout: 60_000 }, async () => {
    for (const call of DIRECT_CALLS) expect(await timingErrors('src/clock/probe.ts', call), call).toBe(0)
  })

  it('lets a dated value and a Clock timer through', { timeout: 60_000 }, async () => {
    for (const call of ['new Date(0)', 'new Date(clock.now())', 'Date.parse("2026-01-01")']) {
      const [result] = await eslint.lintText(`declare const clock: any\nexport const probe = () => ${call}\n`, {
        filePath: 'src/hooks/probe.ts',
      })
      expect(result.messages.filter((m) => m.ruleId !== null && TIMING_RULES.has(m.ruleId)), call).toEqual([])
    }
  })

  it('lets Clock.now() and a Clock timer through', { timeout: 60_000 }, async () => {
    for (const call of ['clock.now()', 'clock.setTimeout(() => {}, 1)', 'clock.requestFrame(() => {})']) {
      const [result] = await eslint.lintText(`declare const clock: any\nexport const probe = () => ${call}\n`, {
        filePath: 'src/store/probe.ts',
      })
      expect(result.messages.filter((m) => m.ruleId !== null && TIMING_RULES.has(m.ruleId)), call).toEqual([])
    }
  })
})
