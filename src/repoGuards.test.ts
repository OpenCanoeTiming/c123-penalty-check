/**
 * CLIENT-OBLIGATIONS L25 and L133: a rendering client imports no interpretation logic from another
 * repository and writes no tier-1 test (a merge rule or an interpretation of upstream data).
 *
 * What is matched, and nothing more:
 *  - L25: a module specifier (or a package.json dependency) in the OpenCanoeTiming scope other than
 *    `@opencanoetiming/c123-contract` and `@opencanoetiming/timing-design-system`; scanned in src/,
 *    tests/ and scripts/.
 *  - L133: a test file (`*.test.ts(x)` under src/, `*.spec.ts` under tests/) that imports a module
 *    whose file name starts with `parse`, `merge` or `interpret`, or an imported name that is a gate
 *    parser (`parse...Gates`, `getPenaltyGates`), a merge helper (`merge...`), an interpretation
 *    helper (`interpret...`) or a finish detector (`detectFinish`).
 * Sample strings below are assembled from parts so this file, which is scanned like every other, does
 * not match itself.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const SCOPE = ['@opencanoetiming', '/'].join('')
const ALLOWED_PACKAGES = ['c123-contract', 'timing-design-system'].map((name) => SCOPE + name)

const sources = {
  ...(import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  ...(import.meta.glob('../tests/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >),
  ...(import.meta.glob('../scripts/**/*.{mjs,js,ts}', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >),
}
const files = Object.entries(sources).map(([path, source]) => ({
  file: path.replace(/^\.\.\//, '').replace(/^\.\//, 'src/'),
  source,
}))

/** Module specifiers a source imports or re-exports. */
function specifiers(source: string): string[] {
  const found: string[] = []
  const patterns = [/\bfrom\s+['"]([^'"]+)['"]/g, /\bimport\s+['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1])
  }
  return found
}

/** Names bound by `import { a, b as c } from '...'`, as imported. */
function importedNames(source: string): string[] {
  const names: string[] = []
  for (const match of source.matchAll(/\bimport\s+(?:type\s+)?(?:\w+\s*,\s*)?\{([^}]*)\}\s*from/g)) {
    for (const part of match[1].split(',')) {
      const name = part.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim()
      if (name) names.push(name)
    }
  }
  return names
}

function foreignImports(source: string): string[] {
  return specifiers(source).filter(
    (specifier) =>
      specifier.startsWith(SCOPE) && !ALLOWED_PACKAGES.some((p) => specifier === p || specifier.startsWith(`${p}/`))
  )
}

const INTERPRETATION_MODULE = /^(parse|merge|interpret)/i
const INTERPRETATION_NAME = /^(parse\w*Gates?\w*|getPenaltyGates|merge\w*|interpret\w*|detectFinish)$/

function tierOneImports(source: string): string[] {
  const modules = specifiers(source).filter((specifier) =>
    INTERPRETATION_MODULE.test(specifier.split('/').pop()!.replace(/\.[cm]?[jt]sx?$/, ''))
  )
  return [...modules, ...importedNames(source).filter((name) => INTERPRETATION_NAME.test(name))]
}

const isTest = (file: string) => /\.test\.tsx?$/.test(file) || /^tests\/.*\.spec\.ts$/.test(file)

describe('repository guards (CLIENT-OBLIGATIONS L25, L133)', () => {
  it('scans src, tests and scripts', () => {
    expect(files.some(({ file }) => file === 'src/App.tsx')).toBe(true)
    expect(files.some(({ file }) => file === 'tests/e2e.spec.ts')).toBe(true)
    expect(files.some(({ file }) => file === 'scripts/race-check.mjs')).toBe(true)
  })

  it('recognises an import from another repository', () => {
    const other = SCOPE + 'c123-server'
    const source = [
      `import { sectionOf } from '${other}/domain'`,
      `import type { Attempt } from '${ALLOWED_PACKAGES[0]}'`,
      `import { Button } from '${ALLOWED_PACKAGES[1]}'`,
      `import schema from '${ALLOWED_PACKAGES[0]}/schemas/error.schema.json'`,
      "import { y } from '../y'",
    ].join('\n')
    expect(foreignImports(source)).toEqual([`${other}/domain`])
  })

  it('recognises a tier-1 style test', () => {
    const gates = ['parse', 'GatesString'].join('')
    const merge = ['merge', 'Runs'].join('')
    const source = [
      `import { ${gates} } from '../utils/gates'`,
      `import { ${merge} as m } from '../x'`,
      `import { x } from './${['interpret', 'Result'].join('')}'`,
      "import { sectionGatesFor } from '../utils/gates'",
    ].join('\n')
    expect(tierOneImports(source)).toEqual([`./${['interpret', 'Result'].join('')}`, gates, merge])
  })

  it('finds no other repository in the sources', () => {
    expect(files.flatMap(({ file, source }) => foreignImports(source).map((s) => `${file}: ${s}`))).toEqual([])
  })

  it('lists only the contract and the design system from the scope in package.json', () => {
    const manifest = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    const declared = Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }).filter((name) =>
      name.startsWith(SCOPE)
    )
    expect(declared.filter((name) => !ALLOWED_PACKAGES.includes(name))).toEqual([])
  })

  it('holds no tier-1 style test', () => {
    const tests = files.filter(({ file }) => isTest(file))
    expect(tests.length).toBeGreaterThan(10)
    expect(tests.flatMap(({ file, source }) => tierOneImports(source).map((s) => `${file}: ${s}`))).toEqual([])
  })
})
