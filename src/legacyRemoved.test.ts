/**
 * The legacy path is gone whole (#192): nothing under src/ names a legacy REST
 * route or the legacy gate-string parser, and no component or shell source
 * imports a deleted module. The forbidden strings are assembled from parts so
 * this file, which is scanned like every other, does not match itself.
 */
import { describe, it, expect } from 'vitest'

const FORBIDDEN_STRINGS = [
  ...['c123', 'xml', 'checks'].map((route) => `/api/${route}/`),
  ['parseResults', 'GatesString'].join(''),
]

/** Modules deleted with the legacy path, src-relative and without extension. */
const DELETED = [
  'legacy',
  'view/legacyAdapter',
  'hooks/useC123WebSocket',
  'hooks/useChecks',
  'hooks/useScoring',
  'hooks/useSchedule',
  'services/scheduleApi',
  'services/coursesApi',
  'services/resultsApi',
  'services/checksApi',
  'services/scoringApi',
  'services/http',
  'types/c123server',
  'types/checks',
  'utils/verification',
]

const sources = Object.entries(
  import.meta.glob('./**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true }) as Record<
    string,
    string
  >
).map(([path, source]) => ({ file: path.replace(/^\.\//, ''), source }))

/** Module specifiers a source imports or re-exports. */
function specifiers(source: string): string[] {
  const found: string[] = []
  const patterns = [
    /\bfrom\s+['"]([^'"]+)['"]/g,
    /\bimport\s+['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) found.push(match[1])
  }
  return found
}

/** A relative specifier resolved against a src-relative file, without extension. */
function resolve(file: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null
  const parts = file.split('/').slice(0, -1)
  for (const segment of specifier.split('/')) {
    if (segment === '..') parts.pop()
    else if (segment !== '.' && segment !== '') parts.push(segment)
  }
  return parts.join('/').replace(/\.(d\.)?[cm]?[jt]sx?$/, '')
}

function deletedImports(file: string, source: string): string[] {
  return specifiers(source)
    .map((specifier) => resolve(file, specifier))
    .filter((target): target is string => target !== null)
    .filter((target) => DELETED.some((d) => target === d || target.startsWith(`${d}/`)))
}

function forbiddenStrings(source: string): string[] {
  return FORBIDDEN_STRINGS.filter((s) => source.includes(s))
}

const presentation = sources.filter(
  ({ file }) => /^(components|shell)\//.test(file) && !/\.test\.tsx?$/.test(file)
)

describe('legacy path removed', () => {
  it('scans the sources under src/', () => {
    expect(sources.some(({ file }) => file === 'App.tsx')).toBe(true)
    expect(presentation.some(({ file }) => file === 'shell/TabletShell.tsx')).toBe(true)
    expect(presentation.some(({ file }) => file === 'components/ResultsGrid/ResultsGrid.tsx')).toBe(true)
  })

  it('recognises a forbidden string and an import of a deleted module', () => {
    const route = ['/api', 'c123', 'scoring'].join('/')
    expect(forbiddenStrings(`fetch(base + '${route}')`)).toEqual([FORBIDDEN_STRINGS[0]])
    const shell = [
      "import { LegacyTablet } from '../legacy/LegacyTablet'",
      "import { useSettings } from '../hooks/useSettings'",
    ].join('\n')
    expect(deletedImports('shell/X.tsx', shell)).toEqual(['legacy/LegacyTablet'])
    const component = [
      "import type { C123ResultRow } from '../../types/c123server'",
      "import { sectionGatesFor } from '../../utils'",
    ].join('\n')
    expect(deletedImports('components/X/X.tsx', component)).toEqual(['types/c123server'])
  })

  it.each(sources.map(({ file }) => file))('%s names no legacy route or parser', (file) => {
    const { source } = sources.find((s) => s.file === file)!
    expect(forbiddenStrings(source)).toEqual([])
  })

  it.each(presentation.map(({ file }) => file))('%s imports no deleted module', (file) => {
    const { source } = presentation.find((s) => s.file === file)!
    expect(deletedImports(file, source)).toEqual([])
  })
})
