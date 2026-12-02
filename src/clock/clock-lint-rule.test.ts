import { describe, expect, it } from 'vitest'
import { ESLint } from 'eslint'

// TEST-ARCHITECTURE §5 / CLIENT-OBLIGATIONS L120: in the new folders, time is read only through the
// injected Clock; src/clock is the only place that calls the real timers. The existing folders join in #188.

const eslint = new ESLint({ cwd: process.cwd() })
const TIMING_RULES = new Set(['no-restricted-globals', 'no-restricted-properties'])

const NEW_FOLDERS = ['store', 'fixture', 'transport', 'view', 'commands', 'write', 'shell', 'live']

const DIRECT_CALLS = [
  'Date.now()',
  'performance.now()',
  'setTimeout(() => {}, 1)',
  'setInterval(() => {}, 1)',
  'requestAnimationFrame(() => {})',
  'window.setTimeout(() => {}, 1)',
  'window.setInterval(() => {}, 1)',
  'globalThis.requestAnimationFrame(() => {})',
]

async function timingErrors(filePath: string, call: string): Promise<number> {
  const [result] = await eslint.lintText(`export const probe = () => ${call}\n`, { filePath })
  return result.messages.filter((m) => m.severity === 2 && m.ruleId !== null && TIMING_RULES.has(m.ruleId)).length
}

describe('lint rule: no direct timer calls in the new folders outside src/clock', () => {
  for (const folder of NEW_FOLDERS) {
    it(`fails on every direct timer call in src/${folder}`, { timeout: 60_000 }, async () => {
      for (const call of DIRECT_CALLS) {
        expect(await timingErrors(`src/${folder}/probe.ts`, call), call).toBeGreaterThan(0)
        expect(await timingErrors(`src/${folder}/probe.test.tsx`, call), `${call} in a test`).toBeGreaterThan(0)
      }
    })
  }

  it('allows them in src/clock', { timeout: 60_000 }, async () => {
    for (const call of DIRECT_CALLS) expect(await timingErrors('src/clock/probe.ts', call), call).toBe(0)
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
