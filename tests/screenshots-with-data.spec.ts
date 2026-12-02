import { test, expect, type Locator, type Page } from '@playwright/test';
import { openFixture } from './helpers/fixture-page';

/**
 * The tablet's states with race data, each from a synthetic fixture (`?source=fixture&fixture=<id>`)
 * played to a step count on the page clock; no server runs. Every test asserts its state in the DOM
 * and then compares a screenshot. The screenshot baselines are the tablet's own discipline, kept
 * locally (`npx playwright test screenshots-with-data.spec.ts --update-snapshots`); CI runs the
 * assertions with `--ignore-snapshots`.
 */
test.use({ viewport: { width: 1366, height: 1024 } });
test.describe.configure({ mode: 'serial' });

const GATE_CELLS = '[role="grid"] td[role="gridcell"]';

/** One gate cell by its aria-label, which names the gate, the bib and the write state. */
const cell = (page: Page, bib: number, gate: number): Locator =>
  page.locator(`${GATE_CELLS}[aria-label^="Gate ${gate}, Bib ${bib}, "]`);

/** The marker CSS-Modules class a cell carries for a check state or a write state. */
const marked = (cellLocator: Locator, marker: 'verified' | 'stale' | 'flagged' | 'writePending') =>
  expect(cellLocator).toHaveClass(new RegExp(`_${marker}_`));
const unmarked = (cellLocator: Locator, marker: 'verified' | 'stale' | 'flagged' | 'writePending') =>
  expect(cellLocator).not.toHaveClass(new RegExp(`_${marker}_`));

async function shoot(page: Page, name: string) {
  await expect(page).toHaveScreenshot(`${name}.png`, { animations: 'disabled' });
}

test.describe('Tablet states from fixtures', () => {
  test('a populated grid scrolls both ways', async ({ page }) => {
    await openFixture(page, 'slalom-k1m-populated-grid');

    await expect(page.locator('td[role="rowheader"]')).toHaveCount(30);
    await expect(page.locator('[role="grid"] th[aria-label^="Gate "]')).toHaveCount(30);
    await expect(page.locator(GATE_CELLS)).toHaveCount(30 * 30);

    // The last row and the last gate start outside the viewport and scroll into it.
    const last = cell(page, 30, 30);
    await expect(last).not.toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    await shoot(page, 'grid-populated-scrolled');
  });

  test('checks: a verified gate and the progress of the footer', async ({ page }) => {
    // Step 1 checks gate 2 of bib 1, step 2 gate 5; the hydration holds one check, gate 1 of bib 2.
    const fixture = await openFixture(page, 'slalom-k1m-check-stale-reverified');
    await marked(cell(page, 2, 1), 'verified');
    await unmarked(cell(page, 1, 2), 'verified');
    await expect(page.locator('footer')).toContainText('1/12');

    await fixture.playTo(2);
    await marked(cell(page, 1, 2), 'verified');
    await marked(cell(page, 1, 5), 'verified');
    await shoot(page, 'checks-verified');
  });

  test('a stale check, re-verified later', async ({ page }) => {
    // Step 3 changes gate 2 of bib 1 upstream; step 4 turns its check stale; step 5 re-verifies it.
    const fixture = await openFixture(page, 'slalom-k1m-check-stale-reverified', 4);
    await marked(cell(page, 1, 2), 'stale');
    await unmarked(cell(page, 1, 2), 'verified');
    await shoot(page, 'check-stale');

    await fixture.playTo(5);
    await marked(cell(page, 1, 2), 'verified');
    await unmarked(cell(page, 1, 2), 'stale');
  });

  test('an open flag, then resolved', async ({ page }) => {
    // Step 1 raises a flag on gate 3 of bib 1; step 2 resolves it.
    const fixture = await openFixture(page, 'slalom-k1m-flag-raised-resolved', 1);
    await marked(cell(page, 1, 3), 'flagged');
    await shoot(page, 'flag-open');

    await fixture.playTo(2);
    await unmarked(cell(page, 1, 3), 'flagged');
  });

  test('a pending write marks its cell and stays pending', async ({ page }) => {
    // Step 2 holds the pending WriteRequest for gate 4 of bib 1; no later step answers it.
    await openFixture(page, 'slalom-k1m-write-stays-pending', 2);
    const target = cell(page, 1, 4);
    await marked(target, 'writePending');
    await expect(target).toHaveAttribute('aria-label', /correction pending/);
    await shoot(page, 'write-pending');
  });

  test('a mismatched write shows what upstream holds, not the correction', async ({ page }) => {
    // Step 2 is pending with the value 2; step 4 resolves it mismatched with the echoed 50.
    const fixture = await openFixture(page, 'slalom-k1m-write-mismatched', 2);
    const target = cell(page, 1, 4);
    await marked(target, 'writePending');
    await expect(target).toHaveText('2');

    await fixture.playTo(4);
    await unmarked(target, 'writePending');
    await expect(target).toHaveText('50');
    await expect(target).not.toHaveAttribute('aria-label', /correction pending/);
    await shoot(page, 'write-mismatched');
  });

  test('a confirmed write leaves no marker', async ({ page }) => {
    await openFixture(page, 'slalom-k1m-write-pending-confirmed', 6);
    await unmarked(cell(page, 1, 4), 'writePending');
    await expect(page.locator(`${GATE_CELLS}[aria-label*="correction pending"]`)).toHaveCount(0);
  });

  test('the race selector lists every race with its progress', async ({ page }) => {
    await openFixture(page, 'slalom-two-classes-two-days');
    const options = page.locator('select[aria-label="Select race"] option');
    await expect(options).toHaveText([
      'Select race...',
      'K1 Men - 1st run (3.4.) 0/12',
      'C1 Women Qualification (4.4.)',
      '● K1 Men - 2nd run (4.4.) 0/4',
      'C1 Women - ZZ9 (3.4.) 0/4',
    ]);
    await shoot(page, 'race-selector');
  });
});
