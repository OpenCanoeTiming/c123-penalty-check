/**
 * The tablet's own choices an operator sees (#194) and its display-lifetime values
 * (CLIENT-OBLIGATIONS L126), in one place so that a later answer is a small change. The default of
 * each is what the tablet does today, on the new API. A field typed with one value is a choice whose
 * alternative needs more than a switch; the comment names the alternative.
 */
/**
 * #194 choice 2: the judge's own correction checks its gate when the server accepts it (`202`), when
 * the write is confirmed, or never.
 */
export type CheckOnOwnWrite = 'on-accept' | 'on-confirmed' | 'never'
export const CHECK_ON_OWN_WRITE: CheckOnOwnWrite = 'on-accept'

/**
 * The period of the Clock tick on which every display-lifetime rule is re-evaluated (CLIENT-OBLIGATIONS
 * L121): the age of a pending write grows on it without new data. Nothing resolves on it.
 */
export const TICK_PERIOD_MS = 1_000

export type TabletPolicy = {
  /**
   * #194 choice 1, the race the tablet opens on: the judge's remembered choice while that race is
   * listed; otherwise the race of the first Attempt on course; otherwise the race whose Standing
   * changed last. Alternative: always follow the running race until the judge picks one.
   */
  raceChoice: 'remembered-then-on-course-then-latest-standing'
  /** #194 choice 2: when the judge's own correction also checks the gate. */
  checkOnOwnWrite: CheckOnOwnWrite
  /** #194 choice 3: a correction on a run that is still open; the holding is built either way. */
  openRunCorrection: 'not-offered' | 'held-until-closed'
  /** #194 choice 5: seconds after which a pending correction is highlighted; null = never, no timeout. */
  pendingHighlightAfterSeconds: number | null
  /** #194 choice 6: a check appears when the server has answered. Alternative: at once, taken back on refusal. */
  checkAppears: 'when-server-answers'
  /**
   * #227: Delete clears a penalty (`value: null`, CONTRACTS §7.3), pending and confirmed like a correction.
   * With `false` the tablet offers no clear: no key, no menu entry, no line in the keyboard help.
   */
  offerClearPenalty: boolean
  /** #194 choice 10: "under review" and provisional results are not marked. */
  markUnderReview: boolean
  markProvisional: boolean
  /** #194 choice 11: a Kayak Cross race is not listed. Listing it read-only is its own issue. */
  listCrossRaces: false
  /** #194 choice 12: the tablet does not join the admin's client channel. Its own issue. */
  joinClientChannel: false
  /** #194 choice 13: silence on an open connection after which the indicator changes. */
  silenceTimeoutMs: number
  /** #194 choice 13: the grid is not dimmed in an outage; nothing is cleared. */
  dimGridOnOutage: boolean
  /** #194 choice 15: check progress and "done", as today. */
  checkProgress: {
    countFinishedWithoutMark: boolean
    emptyGateCheckable: boolean
    openFlagBlocksDone: boolean
  }
}

/**
 * The defaults #194 builds. Not switches here, so not listed: the look of a correction until settled
 * (4), who can be corrected (8, contract rulings), the choices of #227 (a clear reads as a correction until settled; the judge's own clear removes the gate's check per `checkOnOwnWrite`; Delete on an empty cell sends nothing), a result deleted under a pending correction (9, a
 * server decision) and the penalty sum and rank columns (14, as the server delivers them).
 */
export const DEFAULT_TABLET_POLICY: TabletPolicy = {
  raceChoice: 'remembered-then-on-course-then-latest-standing',
  checkOnOwnWrite: CHECK_ON_OWN_WRITE,
  openRunCorrection: 'not-offered',
  pendingHighlightAfterSeconds: null,
  checkAppears: 'when-server-answers',
  offerClearPenalty: true,
  markUnderReview: false,
  markProvisional: false,
  listCrossRaces: false,
  joinClientChannel: false,
  silenceTimeoutMs: 20_000,
  dimGridOnOutage: false,
  checkProgress: {
    countFinishedWithoutMark: true,
    emptyGateCheckable: false,
    openFlagBlocksDone: true,
  },
}

/**
 * #194 choice 3, on the write side (#186): a correction on a finisher still in the on-course set.
 * `disable`: the write is not offered until the Attempt has left the set. `send-and-retry`: it is
 * offered, the server refuses it as `run-not-closed` and the tablet sends it again on the closure.
 */
export type WriteWhileRunOpen = 'disable' | 'send-and-retry'
export const WRITE_WHILE_RUN_OPEN: WriteWhileRunOpen = 'disable'
