/**
 * The tablet's own choices an operator sees and its display-lifetime values
 * (CLIENT-OBLIGATIONS L126), in one place so that a later answer is a small change. The default of
 * each is what the tablet does today, on the new API. A field typed with one value is a choice whose
 * alternative needs more than a switch; the comment names the alternative.
 */
/**
 * The judge's own correction checks its gate when the server accepts it (`202`), when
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
   * The race the tablet opens on: the judge's remembered choice while that race is
   * listed; otherwise the race of the first Attempt on course; otherwise the race whose Standing
   * changed last. Alternative: always follow the running race until the judge picks one.
   */
  raceChoice: 'remembered-then-on-course-then-latest-standing'
  /** When the judge's own correction also checks the gate. */
  checkOnOwnWrite: CheckOnOwnWrite
  /** A correction on a run that is still open; the holding is built either way. */
  openRunCorrection: 'not-offered' | 'held-until-closed'
  /** Seconds after which a pending correction is highlighted; null = never, no timeout. */
  pendingHighlightAfterSeconds: number | null
  /** A check appears when the server has answered. Alternative: at once, taken back on refusal. */
  checkAppears: 'when-server-answers'
  /**
   * Delete clears a penalty (`value: null`, CONTRACTS §7.3), pending and confirmed like a correction.
   * With `false` the tablet offers no clear: no key, no menu entry, no line in the keyboard help.
   */
  offerClearPenalty: boolean
  /** "Under review" and provisional results are not marked. */
  markUnderReview: boolean
  markProvisional: boolean
  /** A Kayak Cross race is not listed. Listing it read-only is its own issue. */
  listCrossRaces: false
  /** The tablet does not join the admin's client channel. Its own issue. */
  joinClientChannel: false
  /** Silence on an open connection after which the indicator changes. */
  silenceTimeoutMs: number
  /** The grid is not dimmed in an outage; nothing is cleared. */
  dimGridOnOutage: boolean
  /** Check progress and "done", as today. */
  checkProgress: {
    countFinishedWithoutMark: boolean
    emptyGateCheckable: boolean
    openFlagBlocksDone: boolean
  }
}

/**
 * The defaults the tablet is built with. Not switches here, so not listed: the look of a correction until
 * settled, who can be corrected (a contract ruling, CONTRACTS §7.3), a clear (it reads as a correction until
 * settled; the judge's own clear removes the gate's check per `checkOnOwnWrite`; Delete on an empty cell sends
 * nothing), a result deleted under a pending correction (a server decision) and the penalty sum and rank
 * columns (as the server delivers them).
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
 * A correction on a run that is still open, on the write side: a correction on a finisher still in the on-course set.
 * `disable`: the write is not offered until the Attempt has left the set. `send-and-retry`: it is
 * offered, the server refuses it as `run-not-closed` and the tablet sends it again on the closure.
 */
export type WriteWhileRunOpen = 'disable' | 'send-and-retry'
export const WRITE_WHILE_RUN_OPEN: WriteWhileRunOpen = 'disable'
