/**
 * Texts for wire tokens, by client-side lookup (CONTRACTS §1.3, §2.4). A token the lookup does not
 * hold is shown verbatim; nothing is parsed out of an id.
 */
import type { PairRole } from '@opencanoetiming/c123-contract'

/** The run of a pair, from `Phase.pair.role`. */
export const RUN_LABELS: Record<PairRole['role'], string> = {
  first: '1st run',
  second: '2nd run',
}

/** Format tokens whose name is not a run of a pair. */
export const FORMAT_LABELS: Readonly<Record<string, string>> = {
  QF: 'Quarter-final',
  SF: 'Semi-final',
  FI: 'Final',
  SUF: 'Super-final',
}

/** The text of a format token; an unknown token verbatim. */
export function formatLabel(format: string): string {
  return Object.hasOwn(FORMAT_LABELS, format) ? FORMAT_LABELS[format] : format
}

/** A `Phase.date` (YYYY-MM-DD) as the race list shows the day: `3.4.` */
export function formatDay(date: string): string {
  const [, month, day] = date.split('-')
  return `${Number(day)}.${Number(month)}.`
}

/** The marks of an `outcome.kind: 'no-result'`, as the result column shows them. */
export const MARK_LABELS: Readonly<Record<string, string>> = {
  dns: 'DNS',
  dnf: 'DNF',
  dsq: 'DSQ',
  'dsq-r': 'DSQ-R',
  dqb: 'DQB',
  cap: 'CAP',
  ral: 'RAL',
  other: 'Other',
}

/** The text of a result mark; an unknown token verbatim. */
export function markLabel(mark: string): string {
  return Object.hasOwn(MARK_LABELS, mark) ? MARK_LABELS[mark] : mark
}
