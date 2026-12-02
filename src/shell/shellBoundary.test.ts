/**
 * The shell is presentational: it renders a TabletView and calls
 * TabletActions, and it reaches no data source of its own. Whatever produces
 * the view - the legacy container today, the view-model later - is mounted
 * outside src/shell.
 */
import { describe, it, expect } from 'vitest'

const FORBIDDEN = [
  'hooks/useC123WebSocket',
  'hooks/useChecks',
  'hooks/useScoring',
  'hooks/useSchedule',
  'services',
  'types/c123server',
]

/** The hooks barrel re-exports the forbidden hooks, so it is forbidden as a whole. */
const FORBIDDEN_EXACT = ['hooks', 'hooks/index']

const sources = import.meta.glob('./**/*.{ts,tsx}', {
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
  return specifiers(source)
    .map((specifier) => resolve(file, specifier))
    .filter((target): target is string => target !== null)
    .filter(
      (target) =>
        FORBIDDEN_EXACT.includes(target) ||
        FORBIDDEN.some((f) => target === f || target.startsWith(`${f}/`))
    )
}

const files = Object.entries(sources)
  .map(([path, source]) => ({ file: path.replace(/^\.\//, 'shell/'), source }))
  .filter(({ file }) => !/\.test\.tsx?$/.test(file))

describe('shell import boundary', () => {
  it('finds the shell sources', () => {
    expect(files.some(({ file }) => file === 'shell/TabletShell.tsx')).toBe(true)
  })

  it('recognises a forbidden import', () => {
    const source = [
      "import { useChecks } from '../hooks/useChecks'",
      "import { useSettingsShortcut } from '../hooks'",
      "import type { C123ResultRow } from '../types/c123server'",
      "import { createFlag } from '../services/checksApi'",
      "import type { Settings } from '../hooks/useSettings'",
    ].join('\n')
    expect(forbiddenImports('shell/X.tsx', source)).toEqual([
      'hooks/useChecks',
      'hooks',
      'types/c123server',
      'services/checksApi',
    ])
  })

  it.each(files.map(({ file }) => file))('%s imports no data source', (file) => {
    const { source } = files.find((f) => f.file === file)!
    expect(forbiddenImports(file, source)).toEqual([])
  })
})
