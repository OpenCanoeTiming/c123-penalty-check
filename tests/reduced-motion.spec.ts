import { test, expect, type Page } from '@playwright/test';
import { openFixture } from './helpers/fixture-page';

/**
 * CO L129: animation the compositor drives (the grid's CSS keyframes) is behind prefers-reduced-motion.
 * Step 1 of the flag fixture raises a flag, the cell that pulses on `no-preference`.
 */

test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

const running = (page: Page) =>
  page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);

test.describe('Reduced motion', () => {
  test('no animation is running once the grid has settled', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openFixture(page, 'slalom-k1m-flag-raised-resolved', 1);
    await expect(page.locator('[class*="flagged"]').first()).toBeVisible();

    await expect.poll(() => running(page)).toBe(0);
  });

  test('the same state does animate without the preference', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openFixture(page, 'slalom-k1m-flag-raised-resolved', 1);
    await expect(page.locator('[class*="flagged"]').first()).toBeVisible();

    expect(await running(page)).toBeGreaterThan(0);
  });
});
