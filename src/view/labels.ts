/**
 * Texts for wire tokens, by client-side lookup (CONTRACTS §1.3, §2.4). A token the lookup does not
 * hold is shown verbatim; nothing is parsed out of an id.
 */
import type { PairRole } from '@opencanoetiming/c123-contract'
import type { PenaltyFailure } from '../commands/penalty'
import type { NotWritableReason } from '../write/writable'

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

/** The corrections list (#194 choice 4; CONTRACTS §2.9, §4, §7.3). */
export const pendingText = (seconds: number) => `pending ${seconds} s`
/** What Canoe123 holds on a gate; an empty gate reads as no penalty, never "null". */
export const holdsText = (value: unknown) => (value === null ? 'Canoe123 holds no penalty' : `Canoe123 holds ${String(value)}`)
export const WRITE_TEXTS = {
  resultGone: 'the result is gone in Canoe123',
  competitorRemoved: 'competitor removed in Canoe123',
  raceRemoved: 'race removed in Canoe123',
  superseded: 'the run was started again; the correction was not applied',
  waitingForClose: 'waiting for the run to close',
} as const

/** A correction the server refused, or that got no answer (CONTRACTS §7.3). */
export const REFUSAL_LABELS: Record<PenaltyFailure, string> = {
  'upstream-disconnected': 'the server has no connection to Canoe123; nothing was sent',
  'team-boat': 'a team boat is corrected in Canoe123, not here',
  cross: 'no penalty corrections in Kayak Cross',
  'attempt-not-found': 'the competitor is no longer in the race',
  'validation-failed': 'the server refused the value',
  'no-answer': 'no answer from the server; it may not have been sent',
  'unexpected-response': 'unexpected answer from the server',
}

/** Why a row takes no penalty write (CONTRACTS §2.5, §7.1; #194 choice 8). */
export const NOT_WRITABLE_TEXTS: Record<NotWritableReason, string> = {
  'run-open': 'run still open',
  'not-finished': 'not finished',
  'team-boat': 'team boat: correct in Canoe123',
  'no-course': 'no course',
}
