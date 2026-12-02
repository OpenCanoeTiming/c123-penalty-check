/**
 * The components render presentation types (src/view/tabletView.ts) and import
 * no legacy wire type, gate parser, schedule hook or service. Whatever feeds
 * them - the legacy adapter today, the view-model later - lives outside
 * src/components.
 */
import { describe, it, expect } from 'vitest'

const FORBIDDEN = ['types/c123server', 'types/checks', 'utils/gates', 'hooks/useSchedule', 'services']

/**
 * The one import that stays: the settings dialog finds the server on the
 * network through the discovery client. It is connection set-up, not race
 * data, and the Settings component is outside this seam.
 */
const ALLOWED: Record<string, string[]> = {
  'components/Settings/Settings.tsx': ['services/discovery-client'],
}

const sources = import.meta.glob('../components/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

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

function forbiddenImports(file: string, source: string): string[] {
  const allowed = ALLOWED[file] ?? []
  return specifiers(source)
    .map((specifier) => resolve(file, specifier))
    .filter((target): target is string => target !== null)
    .filter((target) => FORBIDDEN.some((f) => target === f || target.startsWith(`${f}/`)))
    .filter((target) => !allowed.includes(target))
}

const files = Object.entries(sources).map(([path, source]) => ({
  file: path.replace(/^\.\.\//, ''),
  source,
}))

describe('component import boundary', () => {
  it('finds the component sources', () => {
    expect(files.some(({ file }) => file === 'components/ResultsGrid/ResultsGrid.tsx')).toBe(true)
  })

  it('recognises a forbidden import', () => {
    const source = "import type { C123ResultRow } from '../../types/c123server'\nimport { x } from '../../services/http'"
    expect(forbiddenImports('components/X/X.tsx', source)).toEqual(['types/c123server', 'services/http'])
  })

  it.each(files.map(({ file }) => file))('%s imports nothing from the legacy layer', (file) => {
    const { source } = files.find((f) => f.file === file)!
    expect(forbiddenImports(file, source)).toEqual([])
  })

  it('no component calls the gate parser, through a barrel or otherwise', () => {
    const callers = files.filter(({ source }) => source.includes('parseResultsGatesString')).map(({ file }) => file)
    expect(callers).toEqual([])
  })
})
