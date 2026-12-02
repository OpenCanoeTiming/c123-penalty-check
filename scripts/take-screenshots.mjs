// Takes the documentation screenshots in docs/screenshots from the synthetic fixtures.
//
// Usage: node scripts/take-screenshots.mjs [--port 5188] [--headed]
//
// No server and no shell are involved: Vite's createServer() API serves the tablet on its own port
// (it takes the next free one if that is taken), the tablet plays a fixture (`?source=fixture&fixture=<id>`)
// on the page's clock, and Playwright's API takes the pictures. It runs the same in Git Bash and
// PowerShell. The Playwright baselines under tests/ are a separate discipline (see docs/TESTING.md).
//
// One-time setup: `npx playwright install chromium`.

import { readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, 'docs', 'screenshots')
const FIXTURES = path.join(ROOT, 'tests', 'fixtures', 'synthetic')
const SETTINGS_KEY = 'c123-penalty-check-settings'

const LANDSCAPE = { width: 1366, height: 1024 }
const PORTRAIT = { width: 1024, height: 1366 }

function parseArgs(argv) {
  const o = { port: 5188, headed: false }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--headed') o.headed = true
    else if (argv[i] === '--port') o.port = Number(argv[++i])
    else throw new Error(`unknown argument ${argv[i]}`)
  }
  return o
}

function stepTimes(id) {
  const file = JSON.parse(readFileSync(path.join(FIXTURES, `${id}.json`), 'utf8'))
  return file.steps.map((s) => Date.parse(s.observedAt))
}

/** Opens fixture `id` on a frozen page clock and plays `steps` steps after the hydration step. */
async function openFixture(browser, base, id, { steps = 0, viewport = LANDSCAPE, theme = 'light' } = {}) {
  const context = await browser.newContext({ viewport })
  await context.addInitScript(
    ([key, value]) => localStorage.setItem(key, value),
    [SETTINGS_KEY, JSON.stringify({ theme })]
  )
  const page = await context.newPage()
  const times = stepTimes(id)
  await page.clock.install({ time: times[0] })
  await page.clock.pauseAt(times[0] + 1000)
  await page.goto(`${base}/?source=fixture&fixture=${id}`)
  await page.getByRole('grid', { name: 'Penalty grid' }).waitFor()
  if (steps > 0) await page.clock.runFor(times[steps] - times[0] + steps)
  return page
}

async function shoot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`) })
  console.log(`saved ${name}.png`)
  await page.context().close()
}

const cell = (page, bib, gate) => page.locator(`[role="grid"] td[role="gridcell"][aria-label^="Gate ${gate}, Bib ${bib}, "]`)

async function openSettings(page, tab) {
  await page.click('button[aria-label="Settings"]')
  await page.waitForSelector('[data-testid="settings-panel"]')
  if (tab) await page.getByRole('tab', { name: tab }).click()
}

async function main() {
  const o = parseArgs(process.argv.slice(2))
  await mkdir(OUT, { recursive: true })
  const server = await createServer({
    root: ROOT,
    logLevel: 'warn',
    server: { port: o.port, host: '127.0.0.1', strictPort: false },
  })
  await server.listen()
  const base = server.resolvedUrls.local[0].replace(/\/$/, '')
  const browser = await chromium.launch({ headless: !o.headed })
  try {
    // Without a server address the tablet shows its empty state.
    const bare = await browser.newContext({ viewport: LANDSCAPE })
    const barePage = await bare.newPage()
    await barePage.goto(`${base}/`)
    await barePage.locator('[data-testid="empty-state"]').waitFor()
    await shoot(barePage, '01-disconnected')

    const settings = (tab, name) => async () => {
      const page = await openFixture(browser, base, 'slalom-k1m-one-run')
      await openSettings(page, tab)
      await shoot(page, name)
    }
    await settings(null, '03-settings-panel')()
    await settings('Keyboard', '04-settings-keyboard')()
    await settings('Display', '05-settings-display')()

    let page = await openFixture(browser, base, 'slalom-two-classes-two-days')
    await page.locator('select[aria-label="Select race"]').waitFor()
    await shoot(page, '07-race-selector')

    page = await openFixture(browser, base, 'slalom-k1m-populated-grid')
    await shoot(page, '08-grid-finished')

    page = await openFixture(browser, base, 'slalom-k1m-populated-grid')
    await cell(page, 2, 3).click()
    await page.clock.runFor(500) // the multi-tap window, on the page clock
    await shoot(page, '09-grid-cell-focus')

    page = await openFixture(browser, base, 'slalom-k1m-populated-grid')
    await cell(page, 2, 3).click({ button: 'right' })
    await page.getByRole('menu').waitFor()
    await shoot(page, '13-competitor-actions')

    page = await openFixture(browser, base, 'slalom-k1m-check-stale-reverified', { steps: 2 })
    await shoot(page, '14-check-progress')

    page = await openFixture(browser, base, 'slalom-k1m-check-stale-reverified', { steps: 4 })
    await shoot(page, '15-check-stale')

    page = await openFixture(browser, base, 'slalom-k1m-flag-raised-resolved', { steps: 1 })
    await shoot(page, '16-flag-open')

    page = await openFixture(browser, base, 'slalom-k1m-write-stays-pending', { steps: 2 })
    await shoot(page, '17-write-pending')

    page = await openFixture(browser, base, 'slalom-k1m-populated-grid', { viewport: LANDSCAPE })
    await shoot(page, '18-tablet-landscape')

    page = await openFixture(browser, base, 'slalom-k1m-populated-grid', { viewport: PORTRAIT })
    await shoot(page, '19-tablet-portrait')

    for (const theme of ['light', 'dark']) {
      page = await openFixture(browser, base, 'slalom-k1m-check-stale-reverified', { steps: 2, theme })
      await shoot(page, `23-verification-states-${theme}`)
    }
  } finally {
    await browser.close()
    await server.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
