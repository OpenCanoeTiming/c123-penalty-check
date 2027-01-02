// The tablet's real-race check (tier 4, local; not part of CI: the recordings are not public).
//
//   node scripts/race-check.mjs --server <http address of the on-site process> --control <http address of the player>
//     [--port 4173] [--speed 20] [--headed] [--live]
//
// With --live the tablet is opened while the replay runs, as soon as it is built (the log gives the recording position), and is
// never reloaded: part 1 then also compares what that tablet built from its hydration and `/ws` with REST at the end. Start the
// script right after the dev environment; it stops if the replay has ended before the tablet opens. Without it the tablet is
// opened after the replay, and part 1 compares a fresh hydration with REST.
//
// Prerequisite: a dev environment of c123-server that replays a slalom recording with a two-run race at the speed given with --speed (default 20):
//   node scripts/dev-env.mjs --recording <id> --speed 20        (stop it with --down)
// The script refuses a player that runs at another speed, so that the replay and the check agree.
// The addresses are in its .dev-env/state.json (`server.port`, `player.controlPort`).
//
// The script starts no child process and does not start or stop the dev environment: it builds the tablet with Vite's build()
// API into a temporary directory, serves it with preview(), and drives it with Playwright's API.
//
// 1. Tables: for every listed race, every grid row read from the DOM against the server's REST reads.
// 2. Write round trip: a correction through the grid goes to the player and comes back; with the echo off it stays pending; a
//    clear (Delete, value null) is pending and empty, then confirmed with null, and with the echo off it stays pending.
// 3. Checks and flags: a gate checked, a section verified, a flag raised and resolved through the UI, against /checks.
//
// The expected values are formatted here, by a few lines of its own, not by the tablet's view-model. A difference is a defect of
// the tablet, the server or the player and fails the run; nothing is waived.
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { build, preview } from 'vite'

/** The speed the recording is replayed at (--speed, default 20); the script refuses a player that runs at another. */
let SPEED = 20
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SETTINGS_KEY = 'c123-penalty-check-settings'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseArgs(argv) {
  const o = { port: 4173, speed: 20, headed: false, live: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--headed') o.headed = true
    else if (a === '--live') o.live = true
    else if (a === '--server' || a === '--control' || a === '--port' || a === '--speed') {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`)
      o[a.slice(2)] = argv[++i]
    } else throw new Error(`unknown argument ${a}`)
  }
  if (!o.server || !o.control) throw new Error('usage: --server <http address of the on-site process> --control <http address of the player>')
  o.server = o.server.replace(/\/+$/, '')
  o.control = o.control.replace(/\/+$/, '')
  o.port = Number(o.port)
  o.speed = Number(o.speed)
  if (!(o.speed > 0)) throw new Error('--speed needs a positive number')
  return o
}

// ---- results -------------------------------------------------------------------------------------------------------------
const failures = []
const log = (msg) => console.log(msg)
const fail = (part, msg) => {
  failures.push(`${part}: ${msg}`)
  console.log(`  DIFFERENCE ${part}: ${msg}`)
}
const partFailures = new Map()
function partDone(part) {
  const n = failures.filter((f) => f.startsWith(`${part}:`)).length
  partFailures.set(part, n)
  log(`${part}: ${n === 0 ? 'PASS' : `FAIL (${n} difference${n > 1 ? 's' : ''})`}`)
}

// ---- REST ----------------------------------------------------------------------------------------------------------------
let SERVER = ''
let CONTROL = ''
async function getJson(base, p, init) {
  const res = await fetch(base + p, init)
  const text = await res.text()
  let body = null
  try {
    body = JSON.parse(text)
  } catch {
    /* not JSON */
  }
  return { status: res.status, body }
}
const rest = async (p) => {
  const r = await getJson(SERVER, p)
  if (r.status !== 200) throw new Error(`GET ${p}: ${r.status}`)
  return r.body
}
const player = () => getJson(CONTROL, '/status').then((r) => r.body)
const echo = (mode) => getJson(CONTROL, '/echo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ mode }) })

// ---- the expected values, formatted here -----------------------------------------------------------------------------------
const known = (o) => (o && o.state === 'known' ? o.value : undefined)
const MARKS = { dns: 'DNS', dnf: 'DNF', dsq: 'DSQ', 'dsq-r': 'DSQ-R', dqb: 'DQB', cap: 'CAP', ral: 'RAL', other: 'Other' }

function expectedResult(attempt) {
  const o = known(attempt.outcome)
  if (!o) return ''
  if (o.kind === 'no-result') return MARKS[o.status] ?? o.status
  if (o.kind === 'duration') return `${o.runSeconds.toFixed(2)}s`
  return ''
}
function expectedPenalty(attempt) {
  const o = known(attempt.outcome)
  if (!o || (o.kind !== 'duration' && o.kind !== 'running')) return ''
  return o.penaltySeconds === 0 ? '' : `+${o.penaltySeconds}` // a clean run leaves the column empty, as the legacy tablet did
}
const startOrderOf = (a) => known(a.startOrder) ?? null
const bibCompare = (a, b) => a.bib.localeCompare(b.bib, undefined, { numeric: true })
function byStartOrder(a, b) {
  const sa = startOrderOf(a)
  const sb = startOrderOf(b)
  if (sa !== null && sb !== null && sa !== sb) return sa - sb
  if (sa === null && sb !== null) return 1
  if (sa !== null && sb === null) return -1
  return bibCompare(a, b)
}
function byPlacement(a, b) {
  const pa = known(a.placement)
  const pb = known(b.placement)
  if (pa && pb && pa.order !== pb.order) return pa.order - pb.order
  if (!pa && pb) return 1
  if (pa && !pb) return -1
  return byStartOrder(a, b)
}

/** What the server says the grid of `phaseId` holds: rows in the order of `sortBy`, gates of the course. */
async function expectedGrid(world, phaseId, sortBy) {
  const phase = world.phases.get(phaseId)
  const { attempts, asOfSeq } = await rest(`/api/phases/${encodeURIComponent(phaseId)}/attempts`)
  const entries = world.entries
  const courseId = known(phase.courseId)
  const course = courseId === undefined ? undefined : world.courses.get(courseId)
  const gates = course ? known(course.gates) : undefined
  if (!gates || attempts.length === 0) return { rows: [], gates: [], asOfSeq, attempts }
  const order = sortBy === 'rank' ? byPlacement : byStartOrder
  const rows = [...attempts].sort(order).map((a) => {
    const entryRef = known(a.entry)
    const name = entryRef ? known(entries.get(entryRef.entryId)?.displayName) : undefined
    const cells = known(a.gates) ?? []
    return {
      bib: a.bib,
      name: name ?? '',
      result: expectedResult(a),
      pen: expectedPenalty(a),
      gates: gates.map((g) => cells.find((c) => c.number === g.number)?.penalty ?? null),
    }
  })
  return { rows, gates, asOfSeq, attempts }
}

async function readWorld() {
  const current = await rest('/api/events/current')
  const phases = new Map()
  const entries = new Map()
  for (const c of current.classes) {
    for (const p of (await rest(`/api/classes/${encodeURIComponent(c.classId)}/phases`)).phases) phases.set(p.phaseId, p)
    for (const e of (await rest(`/api/classes/${encodeURIComponent(c.classId)}/entries`)).entries) entries.set(e.entryId, e)
  }
  const courses = new Map(current.courses.map((c) => [c.courseId, c]))
  const classes = new Map(current.classes.map((c) => [c.classId, c]))
  // The listed races: every race Phase of a slalom Class, by programme order, those without one last.
  const order = (p) => known(p.programmeOrder) ?? null
  const listed = [...phases.values()]
    .filter((p) => p.kind === 'race' && classes.get(p.classId)?.discipline === 'slalom')
    .sort((a, b) => {
      const oa = order(a)
      const ob = order(b)
      if (oa !== null && ob !== null && oa !== ob) return oa - ob
      if (oa === null && ob !== null) return 1
      if (oa !== null && ob === null) return -1
      return a.phaseId < b.phaseId ? -1 : a.phaseId > b.phaseId ? 1 : 0
    })
  return { current, phases, entries, courses, classes, listed }
}

const dayOf = (date) => {
  const [, m, d] = date.split('-')
  return `${Number(d)}.${Number(m)}.`
}

// ---- the DOM ----------------------------------------------------------------------------------------------------------------
/** Runs in the page. Rows by the row headers; the gate cells by the gate number in their aria-label. */
function readGridInPage() {
  const grid = document.querySelector('[role="grid"][aria-label="Penalty grid"]')
  if (!grid) return { present: false, columns: [], rows: [] }
  const columns = [...grid.querySelectorAll('th[role="columnheader"]')].map((th) => th.getAttribute('aria-label'))
  const heads = [...grid.querySelectorAll('td[role="rowheader"]')].map((td) => {
    const c = td.closest('tr').children
    return { bib: td.textContent.trim(), name: c[1].textContent.trim(), result: c[2].textContent.trim(), pen: c[3].textContent.trim() }
  })
  const byRow = new Map()
  for (const td of grid.querySelectorAll('td[role="gridcell"]')) {
    const tr = td.closest('tr')
    if (!byRow.has(tr)) byRow.set(tr, [])
    const m = /^Gate (\d+), Bib (.+?), /.exec(td.getAttribute('aria-label') ?? '')
    const text = [...td.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('')
    const tokens = td.className.split(/\s+/)
    const has = (name) => tokens.some((t) => t === name || t.startsWith(`_${name}_`) || t.startsWith(`${name}_`))
    byRow.get(tr).push({
      gate: m ? Number(m[1]) : null,
      bib: m ? m[2] : null,
      text: text.trim(),
      aria: td.getAttribute('aria-label'),
      state: has('flagged') ? 'flagged' : has('stale') ? 'stale' : has('verified') ? 'verified' : 'plain',
      pending: has('writePending'),
    })
  }
  const cellRows = [...byRow.values()]
  return { present: true, columns, rows: heads.map((h, i) => ({ ...h, cells: cellRows[i] ?? [] })) }
}

const cellText = (v) => (v === null ? '' : String(v))

/** The differences between the grid read from the DOM and what the server holds; empty when they agree. */
function diffGrid(label, dom, exp) {
  const out = []
  if (exp.rows.length === 0) {
    if (dom.rows.length > 0) out.push(`${label}: the grid shows ${dom.rows.length} rows, the server holds none to show`)
    return out
  }
  if (!dom.present) return [`${label}: no grid, the server holds ${exp.rows.length} rows`]
  const expColumns = exp.gates.map((g) => `Gate ${g.number}${g.kind === 'upstream' ? ' (reverse)' : ''}`)
  if (dom.columns.join('|') !== expColumns.join('|')) out.push(`${label}: columns ${dom.columns.join(',')} instead of ${expColumns.join(',')}`)
  const domBibs = dom.rows.map((r) => r.bib)
  const expBibs = exp.rows.map((r) => r.bib)
  for (const b of expBibs) if (!domBibs.includes(b)) out.push(`${label}: missing row, bib ${b}`)
  for (const b of domBibs) if (!expBibs.includes(b)) out.push(`${label}: extra row, bib ${b}`)
  if (out.length === 0 && domBibs.join(',') !== expBibs.join(',')) {
    const i = domBibs.findIndex((b, k) => b !== expBibs[k])
    out.push(`${label}: row order differs from position ${i + 1}: grid ${domBibs.slice(i, i + 4).join(',')}, server ${expBibs.slice(i, i + 4).join(',')}`)
  }
  for (const e of exp.rows) {
    const d = dom.rows.find((r) => r.bib === e.bib)
    if (!d) continue
    for (const f of ['name', 'result', 'pen']) {
      if (d[f] !== e[f]) out.push(`${label}: bib ${e.bib} ${f}: grid "${d[f]}", server "${e[f]}"`)
    }
    exp.gates.forEach((g, i) => {
      const cell = d.cells.find((c) => c.gate === g.number)
      if (!cell) out.push(`${label}: bib ${e.bib} gate ${g.number}: no cell`)
      else if (cell.text !== cellText(e.gates[i])) out.push(`${label}: bib ${e.bib} gate ${g.number}: grid "${cell.text}", server "${cellText(e.gates[i])}"`)
    })
  }
  return out
}

/** The state each cell must show, from /checks: an open flag, else the check's status, else plain (CONTRACTS §2.10). */
async function expectedCheckStates(phaseId, attempts) {
  const { checks, flags } = await rest(`/api/phases/${encodeURIComponent(phaseId)}/checks`)
  const map = new Map()
  for (const a of attempts) {
    const run = known(a.run)
    if (run === undefined) continue
    const mine = (x) => x.attemptId === a.attemptId && x.run === run
    for (const c of checks.filter(mine)) map.set(`${a.bib}:${c.gate}`, c.status)
    for (const f of flags.filter(mine)) if (f.resolution === undefined) map.set(`${a.bib}:${f.gate}`, 'flagged')
  }
  return { map, checks, flags }
}

function diffStates(label, dom, states) {
  const out = []
  for (const r of dom.rows) {
    for (const c of r.cells) {
      const want = states.get(`${r.bib}:${c.gate}`) ?? 'plain'
      if (c.state !== want) out.push(`${label}: bib ${r.bib} gate ${c.gate}: grid shows ${c.state}, /checks says ${want}`)
    }
  }
  return out
}

// ---- the page --------------------------------------------------------------------------------------------------------------
const GRID_SETTLE_MS = 8000
async function selectRace(page, phaseId) {
  await page.selectOption('select[aria-label="Select race"]', phaseId)
}
/** Clicks a cell and waits until the grid has made it the focused one (a tap is told apart from a double tap first). */
async function focusCell(cell) {
  await cell.click({ position: { x: 6, y: 6 } })
  for (let i = 0; i < 50 && (await cell.getAttribute('tabindex')) !== '0'; i++) await sleep(50)
}

/** Reads the grid once the number of rows is `want` (or after the settle time, so that the difference is reported). */
async function readGrid(page, want) {
  try {
    await page.waitForFunction(
      ({ want }) => document.querySelectorAll('td[role="rowheader"]').length === want,
      { want },
      { timeout: GRID_SETTLE_MS }
    )
  } catch {
    /* read what is there */
  }
  await sleep(200)
  return page.evaluate(readGridInPage)
}

/** Reads again until `check` finds no difference, for at most `ms`; returns the last differences. */
async function until(page, want, check, ms = 8000) {
  const end = Date.now() + ms
  for (;;) {
    const dom = await readGrid(page, want)
    const diffs = await check(dom)
    if (diffs.length === 0 || Date.now() > end) return { dom, diffs }
    await sleep(300)
  }
}

/**
 * The player's echo comes back within a few milliseconds of the pending message, in the same frame of the page, so the pending state cannot be
 * seen otherwise: for the first correction the frames from its confirmation on are delivered to the page `hold.ms` later, in order.
 */
const hold = { ms: 0 }
async function newPage(browser, o, sortBy) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } })
  // While `hold.ms` > 0, from the first confirmed write on, every frame to the page is delayed by it, in order.
  await context.routeWebSocket(/\/ws$/, (ws) => {
    const server = ws.connectToServer()
    ws.onMessage((m) => server.send(m))
    let queue = null
    server.onMessage((m) => {
      if (queue === null && hold.ms > 0 && typeof m === 'string' && m.includes('"type":"write.updated"') && m.includes('"status":"confirmed"')) {
        queue = []
        setTimeout(() => {
          for (const q of queue) ws.send(q)
          queue = null
        }, hold.ms)
      }
      if (queue !== null) queue.push(m)
      else ws.send(m)
    })
  })
  const settings = { serverUrl: `${SERVER.replace(/^http/, 'ws')}/ws`, theme: 'light', sortBy }
  await context.addInitScript(
    ({ key, value }) => {
      if (!window.sessionStorage.getItem('race-check-seeded')) {
        window.localStorage.setItem(key, JSON.stringify(value))
        window.sessionStorage.setItem('race-check-seeded', '1')
      }
    },
    { key: SETTINGS_KEY, value: settings }
  )
  const page = await context.newPage()
  page.on('pageerror', (e) => console.log(`  page error: ${e.message}`))
  await page.goto(o.tabletUrl)
  await page.waitForSelector('select[aria-label="Select race"]', { timeout: 30000 })
  return page
}

// ---- main ------------------------------------------------------------------------------------------------------------------
async function waitForReplayEnd() {
  log(`waiting for the replay to end (speed ${SPEED}) and the server's state to stop changing`)
  for (;;) {
    const s = await player()
    if (s.speed !== SPEED) throw new Error(`the player runs at speed ${s.speed}; this check is defined at speed ${SPEED}: start the dev environment with --speed ${SPEED}`)
    if (s.state === 'stopped') break
    await sleep(2000)
  }
  // The server re-observes the snapshot on every poll, which moves `asOfSeq` and every `observedAt` with nothing changed: the state
  // is stable when what the Attempts hold, without `observedAt`, stops changing.
  let last = ''
  let stableSince = Date.now()
  for (;;) {
    const now = await digestAll()
    if (now !== last) {
      last = now
      stableSince = Date.now()
    } else if (Date.now() - stableSince > 10000) break
    await sleep(1000)
  }
  log('replay ended; the Attempts of every race stayed unchanged for 10 s')
}

const withoutObservedAt = (o) => JSON.stringify(o, (k, v) => (k === 'observedAt' ? undefined : v))
async function digestPhase(phaseId) {
  return withoutObservedAt((await rest(`/api/phases/${encodeURIComponent(phaseId)}/attempts`)).attempts)
}
async function digestAll() {
  const current = await rest('/api/events/current')
  const ids = new Set(current.pendingPhaseIds)
  for (const c of current.classes) for (const p of (await rest(`/api/classes/${encodeURIComponent(c.classId)}/phases`)).phases) ids.add(p.phaseId)
  const parts = []
  for (const id of [...ids].sort()) parts.push(await digestPhase(id))
  return parts.join('\n')
}

const writableAttempt = (a, onCourse) =>
  known(a.status) === 'finished' &&
  known(a.outcome)?.kind === 'duration' &&
  !onCourse.has(a.attemptId) &&
  Array.isArray(known(a.gates)) &&
  known(a.gates).filter((g) => g.penalty !== null).length >= 6

async function main() {
  const o = parseArgs(process.argv.slice(2))
  SERVER = o.server
  CONTROL = o.control
  SPEED = o.speed
  log(`race-check: server ${SERVER}, player ${CONTROL}, speed ${SPEED}`)
  const status = await player()
  log(`recording position ${status.position}/${status.duration} ms, state ${status.state}`)
  if (o.live && status.state === 'stopped') throw new Error('--live needs the replay to be running: start this script right after the dev environment')

  const outDir = await mkdtemp(path.join(tmpdir(), 'c123-race-check-'))
  const configFile = path.join(ROOT, 'vite.config.ts')
  await build({ root: ROOT, configFile, logLevel: 'warn', build: { outDir, emptyOutDir: true } })
  const previewServer = await preview({
    root: ROOT,
    configFile,
    logLevel: 'warn',
    build: { outDir },
    preview: { port: o.port, host: '127.0.0.1', strictPort: false },
  })
  o.tabletUrl = previewServer.resolvedUrls.local[0]
  log(`tablet built and served at ${o.tabletUrl}`)
  const browser = await chromium.launch({ headless: !o.headed })
  try {
    // --live: opened now, while the replay runs, and never reloaded; after its hydration it holds only what `/ws` delivered.
    let live = null
    if (o.live) {
      const at = await player()
      if (at.state === 'stopped') throw new Error('--live: the replay ended while the tablet was built; start the dev environment again')
      live = await newPage(browser, o, 'startOrder')
      log(`live tablet opened at recording position ${at.position}/${at.duration} ms; it will not be reloaded`)
    }
    await waitForReplayEnd()
    await run(browser, o, live)
  } finally {
    await echo('on').catch(() => undefined)
    await browser.close()
    await previewServer.close()
    await rm(outDir, { recursive: true, force: true })
  }
}

/** The race list and every grid row of every listed race, read from the page, against REST. `tag` names the tablet in the log. */
async function compareTables(page, world, P, tag) {
  const multiDay = new Set(world.listed.map((p) => p.date)).size > 1
  const options = await page.$$eval('select[aria-label="Select race"] option', (os) => os.map((x) => ({ value: x.value, text: x.textContent })))
  const optionIds = options.filter((x) => x.value !== '').map((x) => x.value)
  const expIds = world.listed.map((p) => p.phaseId)
  if (optionIds.join(',') !== expIds.join(',')) fail(P, `${tag ? tag + ': ' : ''}race list ${optionIds.join(',')} instead of ${expIds.join(',')}`)
  for (const p of world.listed) {
    const title = known(p.title)
    const text = options.find((x) => x.value === p.phaseId)?.text
    const want = title === undefined ? undefined : multiDay ? `${title} (${dayOf(p.date)})` : title
    if (want !== undefined && text !== undefined && !text.includes(want)) fail(P, `race ${p.phaseId}: label "${text}" does not hold "${want}"`)
  }
  let rowsTotal = 0
  let cellsTotal = 0
  for (const p of world.listed) {
    await selectRace(page, p.phaseId)
    const exp = await expectedGrid(world, p.phaseId, 'startOrder')
    const { dom, diffs } = await until(page, exp.rows.length, async (d) => diffGrid(p.phaseId, d, exp), 4000)
    if ((await digestPhase(p.phaseId)) !== withoutObservedAt(exp.attempts)) fail(P, `${p.phaseId}: the server's Attempts changed during the read`)
    for (const d of diffs) fail(P, tag ? `${tag}: ${d}` : d)
    if (exp.attempts.length > 0 && exp.rows.length === 0) fail(P, `${p.phaseId}: ${exp.attempts.length} Attempts but no expected rows (course unknown?)`)
    rowsTotal += dom.rows.length
    cellsTotal += dom.rows.reduce((n, r) => n + r.cells.length, 0)
    log(`  ${p.phaseId}: ${exp.rows.length} rows expected, ${dom.rows.length} shown${diffs.length ? `, ${diffs.length} differences` : ''}`)
  }
  if (rowsTotal === 0 || cellsTotal === 0) fail(P, 'nothing was compared: 0 rows or 0 gate cells in total')
  log(`  ${world.listed.length} races, ${rowsTotal} rows, ${cellsTotal} gate cells compared (bib, name, result or mark, penalty sum, gate cells, gate columns)`)
}

async function run(browser, o, live) {
  const world = await readWorld()
  // The two-run race with the most competitors (the first of them in programme order).
  const attemptCount = async (p) => (await rest(`/api/phases/${encodeURIComponent(p.phaseId)}/attempts`)).attempts.length
  let pair
  let most = -1
  for (const p of world.listed.filter((x) => x.pair && world.phases.has(x.pair.siblingPhaseId))) {
    const n = await attemptCount(p)
    if (n > most) [pair, most] = [p, n]
  }
  if (!pair) throw new Error('the recording holds no two-run race (a Phase with a sibling Phase)')
  log(`races listed: ${world.listed.length}; two-run race: ${pair.phaseId} and ${pair.pair.siblingPhaseId}`)

  // ---- 1. tables -------------------------------------------------------------------------------------------------------------
  log('\n== 1. Tables')
  {
    const P = '1 tables'
    if (live) {
      log('  the tablet opened at the start of the replay, never reloaded:')
      await compareTables(live, world, P, 'live tablet')
      await live.context().close()
    }
    const page = await newPage(browser, o, 'startOrder')
    await compareTables(page, world, P, '')
    await page.context().close()

    // The grid has no rank column: the rank is read as the order of the rows under the "Results" sort.
    const ranked = await newPage(browser, o, 'rank')
    for (const p of world.listed) {
      await selectRace(ranked, p.phaseId)
      const exp = await expectedGrid(world, p.phaseId, 'rank')
      const { diffs } = await until(ranked, exp.rows.length, async (d) => diffGrid(`${p.phaseId} (Results order)`, d, exp), 4000)
      for (const d of diffs) fail(P, d)
    }
    log('  rank: the rows of every race in the order of the delivered placement (the grid shows no rank column)')
    await ranked.context().close()
    partDone(P)
  }

  // ---- 2. write round trip -----------------------------------------------------------------------------------------------------
  log('\n== 2. Write round trip')
  const phaseId = pair.phaseId
  const page = await newPage(browser, o, 'startOrder')
  const onCourse = new Set((await rest('/api/oncourse')).attempts.map((a) => a.attemptId))
  const exp0 = await expectedGrid(world, phaseId, 'startOrder')
  const candidates = exp0.attempts
    .filter((a) => writableAttempt(a, onCourse) && known(world.entries.get(known(a.entry)?.entryId)?.isTeam) === false)
    .sort(byPlacement)
  if (candidates.length < 2) throw new Error(`${phaseId}: fewer than two finished, closed single-boat runs`)
  const [target, other] = candidates
  const gatesOf = (a) => known(a.gates).filter((g) => g.penalty !== null)
  // Two gates of the target, with the value to write: different from the value held.
  const [g1, g2] = gatesOf(target).slice(0, 2)
  const pick = (g) => (g.penalty === 2 ? 0 : 2)
  await selectRace(page, phaseId)
  await readGrid(page, exp0.rows.length)
  const cellOf = (bib, gate) => page.locator(`td[role="gridcell"][aria-label^="Gate ${gate}, Bib ${bib}, "]`)
  const writes = []
  page.on('response', async (res) => {
    if (res.request().method() === 'POST' && /\/penalty$/.test(res.url())) writes.push({ status: res.status(), body: await res.json().catch(() => null) })
  })
  const attemptNow = async (bib) => (await rest(`/api/phases/${encodeURIComponent(phaseId)}/attempts`)).attempts.find((a) => a.bib === bib)

  async function correct(g, label, value = pick(g)) {
    const cell = cellOf(target.bib, g.number)
    await cell.scrollIntoViewIfNeeded()
    // Record every state the cell goes through, so that a short pending interval is not missed by polling.
    await cell.evaluate((td) => {
      window.__cellStates = []
      const snap = () =>
        window.__cellStates.push({
          pending: /correction pending/.test(td.getAttribute('aria-label') ?? ''),
          text: [...td.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim(),
          at: performance.now(),
        })
      window.__cellObserver?.disconnect()
      window.__cellObserver = new MutationObserver(snap)
      window.__cellObserver.observe(td, { attributes: true, childList: true, characterData: true, subtree: true })
      snap()
    })
    const before = writes.length
    await focusCell(cell)
    await page.keyboard.press(value === null ? 'Delete' : String(value))
    for (let i = 0; i < 50 && writes.length === before; i++) await sleep(100)
    const w = writes[before]
    if (!w || w.status !== 202) {
      fail('2 write round trip', `${label}: the correction of bib ${target.bib} gate ${g.number} to ${value} was not answered 202 (${JSON.stringify(w)})`)
      return null
    }
    return { value, writeId: w.body.writeId, cell }
  }
  const statesOf = (cell) => cell.evaluate(() => window.__cellStates)

  const P2 = '2 write round trip'
  log(`  target: ${phaseId} bib ${target.bib} (${known(world.entries.get(known(target.entry).entryId).displayName)}), gates ${g1.number} (${g1.penalty}) and ${g2.number} (${g2.penalty})`)
  const s0 = await player()
  log(`  player writes before: ${JSON.stringify(s0.writes)}`)

  // echo on: pending with the new value, then the marker gone
  hold.ms = 1500
  const first = await correct(g1, 'echo on')
  if (first) {
    let confirmed = null
    for (let i = 0; i < 100; i++) {
      confirmed = (await getJson(SERVER, `/api/writes/${first.writeId}`)).body
      if (confirmed && confirmed.status !== 'pending') break
      await sleep(100)
    }
    const held = known((await attemptNow(target.bib)).gates).find((g) => g.number === g1.number)?.penalty
    const stillPending = (await statesOf(first.cell)).at(-1).pending
    if (!stillPending) fail(P2, 'echo on: the marker was gone before the confirmation reached the page')
    for (let i = 0; i < 60 && (await statesOf(first.cell)).at(-1).pending; i++) await sleep(100)
    hold.ms = 0
    const states = await statesOf(first.cell)
    const pendingState = states.filter((s) => s.pending).at(-1)
    if (!pendingState) fail(P2, `echo on: the cell of gate ${g1.number} was never marked pending (states ${JSON.stringify(states.map((s) => [s.pending, s.text]))})`)
    else if (pendingState.text !== String(first.value)) fail(P2, `echo on: the pending cell showed "${pendingState.text}", not the new value ${first.value} (states ${JSON.stringify(states.map((x) => [x.pending, x.text]))})`)
    const last = states[states.length - 1]
    if (last.pending) fail(P2, 'echo on: the pending marker is still there after the echo')
    if (!confirmed || confirmed.status !== 'confirmed') fail(P2, `echo on: GET /api/writes/${first.writeId} reads ${JSON.stringify(confirmed)} instead of confirmed`)
    else {
      const cv = confirmed.confirmedValue
      if (!cv || cv.gate !== g1.number || cv.value !== first.value) fail(P2, `echo on: confirmedValue ${JSON.stringify(cv)} instead of gate ${g1.number} value ${first.value}`)
    }
    if (held !== first.value) fail(P2, `echo on: the Attempt's gate ${g1.number} holds ${held}, not ${first.value}`)
    const text = (await first.cell.evaluate((td) => [...td.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim()))
    if (text !== String(first.value)) fail(P2, `echo on: the cell shows "${text}" after the echo, not ${first.value}`)
    log(`  echo on: write ${first.writeId}: cell pending with ${pendingState?.text} (the confirmation frame held back ${1500} ms in the page), then clear; the write reads ${confirmed?.status}, gate ${g1.number} holds ${held}`)
  }
  const s1 = await player()
  if (s1.writes.commands !== s0.writes.commands + 1 || s1.writes.applied !== s0.writes.applied + 1) fail(P2, `echo on: the player counts ${JSON.stringify(s1.writes)} after one correction (before ${JSON.stringify(s0.writes)})`)

  let ageNote = ''
  // echo off: a second correction stays pending, its age grows, nothing resolves it
  await echo('off')
  const second = await correct(g2, 'echo off')
  if (second) {
    await sleep(1000)
    const states = await statesOf(second.cell)
    if (!states.some((s) => s.pending && s.text === String(second.value))) fail(P2, `echo off: the cell of gate ${g2.number} was not marked pending with ${second.value}`)
    await page.locator('button[aria-label^="Corrections:"]').click()
    const age = async () => {
      const t = await page.locator('.corrections-entry--pending .corrections-text').first().textContent()
      const m = /pending (\d+) s/.exec(t ?? '')
      return m ? Number(m[1]) : null
    }
    // The age counts from the tablet's own receipt of the pending write, on the page's own clock (CONTRACTS §2.9; never from
    // `submittedAt`, which is on the process's clock and at speed 20 runs hours ahead), so the page's clock is left alone: the age
    // starts near 0 s and must grow with the page's time.
    await sleep(1500)
    const a1 = await age()
    await sleep(12000)
    const a2 = await age()
    if (a1 === null || a2 === null || a2 < a1 + 10) fail(P2, `echo off: the pending age went from ${a1} to ${a2} s over 12 s`)
    if (a1 !== null && a1 > 30) fail(P2, `echo off: the pending age is ${a1} s shortly after the write; it counts from the tablet's receipt`)
    ageNote = `age ${a1} s then ${a2} s, counted from the tablet's receipt on the page's own clock`
    await page.keyboard.press('Escape')
    const w = (await getJson(SERVER, `/api/writes/${second.writeId}`)).body
    if (!w || w.status !== 'pending') fail(P2, `echo off: GET /api/writes/${second.writeId} reads ${JSON.stringify(w)} instead of pending`)
    const after = await statesOf(second.cell)
    if (!after[after.length - 1].pending) fail(P2, 'echo off: the pending marker went although nothing resolved the write')
    const s2 = await player()
    if (s2.writes.commands !== s1.writes.commands + 1 || s2.writes.ignored !== s1.writes.ignored + 1) fail(P2, `echo off: the player counts ${JSON.stringify(s2.writes)} (before ${JSON.stringify(s1.writes)})`)
    log(`  echo off: write ${second.writeId} pending 12 s later, ${ageNote}, the write reads ${w?.status}, player ${JSON.stringify(s2.writes)}`)
  }

  // echo off: a clear stays pending too: the cell is empty with the marker, and nothing resolves it
  const g3 = gatesOf(target)[2]
  if (!g3) fail(P2, `echo off: bib ${target.bib} has no third gate holding a penalty for the clear`)
  else {
    const s2b = await player()
    const held = await correct(g3, 'clear, echo off', null)
    if (held) {
      await sleep(12000)
      const states = await statesOf(held.cell)
      if (!states.some((x) => x.pending && x.text === '')) fail(P2, `clear, echo off: the cell of gate ${g3.number} was not empty and pending (states ${JSON.stringify(states.map((x) => [x.pending, x.text]))})`)
      const last = states[states.length - 1]
      if (!last.pending || last.text !== '') fail(P2, `clear, echo off: 12 s later the cell reads ${JSON.stringify(last)}, not empty and pending`)
      const w = (await getJson(SERVER, `/api/writes/${held.writeId}`)).body
      if (!w || w.status !== 'pending') fail(P2, `clear, echo off: GET /api/writes/${held.writeId} reads ${JSON.stringify(w)} instead of pending`)
      const s2c = await player()
      if (s2c.writes.commands !== s2b.writes.commands + 1 || s2c.writes.ignored !== s2b.writes.ignored + 1) fail(P2, `clear, echo off: the player counts ${JSON.stringify(s2c.writes)} (before ${JSON.stringify(s2b.writes)})`)
      log(`  clear, echo off: write ${held.writeId}: cell empty and pending, still pending 12 s later, the write reads ${w?.status}, player ${JSON.stringify(s2c.writes)}`)
    }
  }
  await echo('on')

  // a clear (Delete): value null, answered 202, the cell empty at once with the marker, then confirmed with null
  if (first) {
    const s3 = await player()
    hold.ms = 1500
    const clear = await correct(g1, 'clear', null)
    if (clear) {
      let confirmed = null
      for (let i = 0; i < 100; i++) {
        confirmed = (await getJson(SERVER, `/api/writes/${clear.writeId}`)).body
        if (confirmed && confirmed.status !== 'pending') break
        await sleep(100)
      }
      const held = known((await attemptNow(target.bib)).gates).find((g) => g.number === g1.number)?.penalty
      for (let i = 0; i < 60 && (await statesOf(clear.cell)).at(-1).pending; i++) await sleep(100)
      hold.ms = 0
      const states = await statesOf(clear.cell)
      const pendingState = states.filter((s) => s.pending).at(-1)
      if (!pendingState) fail(P2, `clear: the cell of gate ${g1.number} was never marked pending (states ${JSON.stringify(states.map((s) => [s.pending, s.text]))})`)
      else if (pendingState.text !== '') fail(P2, `clear: the pending cell showed "${pendingState.text}", not the empty value`)
      if (states[states.length - 1].pending) fail(P2, 'clear: the pending marker is still there after the echo')
      if (!confirmed || confirmed.status !== 'confirmed') fail(P2, `clear: GET /api/writes/${clear.writeId} reads ${JSON.stringify(confirmed)} instead of confirmed`)
      else if (confirmed.confirmedValue?.gate !== g1.number || confirmed.confirmedValue.value !== null) fail(P2, `clear: confirmedValue ${JSON.stringify(confirmed.confirmedValue)} instead of gate ${g1.number} value null`)
      if (held !== null) fail(P2, `clear: the Attempt's gate ${g1.number} holds ${held}, not null`)
      const text = await clear.cell.evaluate((td) => [...td.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim())
      if (text !== '') fail(P2, `clear: the cell shows "${text}" after the echo, not empty`)
      log(`  clear: write ${clear.writeId}: cell empty and pending, then empty without the marker; the write reads ${confirmed?.status} with confirmedValue ${JSON.stringify(confirmed?.confirmedValue)}, gate ${g1.number} holds ${held}`)
    }
    hold.ms = 0
    const s4 = await player()
    if (s4.writes.commands !== s3.writes.commands + 1 || s4.writes.applied !== s3.writes.applied + 1) fail(P2, `clear: the player counts ${JSON.stringify(s4.writes)} after one clear (before ${JSON.stringify(s3.writes)})`)
  }
  partDone(P2)

  // ---- 3. checks and flags ------------------------------------------------------------------------------------------------------
  log('\n== 3. Checks and flags')
  const P3 = '3 checks and flags'
  {
    const gs = gatesOf(other)
    const before = (await expectedCheckStates(phaseId, exp0.attempts)).map
    const [gc, gs1, gf] = gs.filter((g) => !before.has(`${other.bib}:${g.number}`)).slice(0, 3)
    const cell = (g) => cellOf(other.bib, g.number)
    const compare = async (label) => {
      const exp = await expectedGrid(world, phaseId, 'startOrder')
      const { diffs } = await until(page, exp.rows.length, async (d) => diffStates(label, d, (await expectedCheckStates(phaseId, exp.attempts)).map), 6000)
      for (const d of diffs) fail(P3, d)
      return (await expectedCheckStates(phaseId, exp.attempts)).map
    }
    log(`  target: ${phaseId} bib ${other.bib}, check gate ${gc.number}, section at gate ${gs1.number}, flag on gate ${gf.number}`)
    await focusCell(cell(gc))
    await page.keyboard.press(' ')
    let map = await compare('after the check')
    if (map.get(`${other.bib}:${gc.number}`) !== 'verified') fail(P3, `gate ${gc.number} is not verified on the server after Space`)
    await focusCell(cell(gs1))
    await page.keyboard.press('Shift+ ')
    map = await compare('after the section')
    if (map.get(`${other.bib}:${gs1.number}`) !== 'verified') fail(P3, `gate ${gs1.number} is not verified on the server after Shift+Space`)
    log(`  checked gate ${gc.number} and verified the section of gate ${gs1.number}: the grid agrees with /checks`)

    await cell(gf).click({ button: 'right', position: { x: 6, y: 6 } })
    await page.getByRole('menuitem', { name: /Add flag/ }).click()
    await page.getByPlaceholder('What is being disputed or should be reviewed?').fill('race-check flag')
    await page.getByText('0 (Clear)', { exact: true }).click()
    await page.getByRole('button', { name: 'Add flag', exact: true }).click()
    map = await compare('after the flag')
    if (map.get(`${other.bib}:${gf.number}`) !== 'flagged') fail(P3, `gate ${gf.number} is not flagged on the server after the dialog`)
    const flag = (await expectedCheckStates(phaseId, exp0.attempts)).flags.find((f) => f.gate === gf.number && f.resolution === undefined)
    if (!flag || flag.comment !== 'race-check flag' || flag.suggestedValue !== 0) fail(P3, `the flag on the server is ${JSON.stringify(flag)}`)
    log(`  flag raised on gate ${gf.number}: the grid shows it flagged, /checks holds it open`)

    await cell(gf).click({ button: 'right', position: { x: 6, y: 6 } })
    await page.getByRole('menuitem', { name: /Resolve flag/ }).click()
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    map = await compare('after the resolution')
    const resolved = (await expectedCheckStates(phaseId, exp0.attempts)).flags.find((f) => f.flagId === flag?.flagId)
    if (!resolved || resolved.resolution === undefined) fail(P3, `the flag on the server is not resolved: ${JSON.stringify(resolved)}`)
    if (map.get(`${other.bib}:${gf.number}`) === 'flagged') fail(P3, `gate ${gf.number} is still flagged on the server after the resolution`)
    log(`  flag resolved: the grid and /checks agree`)
  }
  partDone(P3)
  await page.context().close()
}

try {
  await main()
  console.log('')
  for (const [part, n] of partFailures) console.log(`${part}: ${n === 0 ? 'PASS' : 'FAIL'}`)
  if (failures.length > 0) {
    console.log(`\n${failures.length} difference${failures.length > 1 ? 's' : ''}:`)
    for (const f of failures) console.log(`  ${f}`)
    process.exitCode = 1
  } else console.log('\nrace-check: PASS')
} catch (e) {
  console.error(`race-check: ${e.stack ?? e}`)
  process.exitCode = 2
}
