import { test, expect, type Page } from '@playwright/test';
import { openFixture } from './helpers/fixture-page';

/**
 * E2E Tests for C123 Penalty Check Application
 *
 * These tests verify actual application behavior without a server: the tablet plays a synthetic
 * fixture (`?source=fixture`). They test UI navigation, settings, and basic functionality.
 */

// Only run on chromium to simplify test execution
test.skip(({ browserName }) => browserName !== 'chromium', 'Chromium only');

async function openTablet(page: Page) {
  await openFixture(page, 'slalom-k1m-one-run');
}

test.describe('Connection Tests', () => {
  test('should show the live status on a fixture', async ({ page }) => {
    await openTablet(page);

    await expect(page.getByText('LIVE', { exact: true })).toBeVisible();
  });

  test('should display empty state while no server is known', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('[data-testid="empty-state"]')).toBeVisible();
  });
});

test.describe('Settings Panel Tests', () => {
  test('should open settings panel from header button', async ({ page }) => {
    await openTablet(page);

    // Click settings button
    await page.click('button[aria-label="Settings"]');

    // Settings panel should be visible
    await expect(page.locator('[data-testid="settings-panel"]')).toBeVisible();
  });

  test('should close settings with close button', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Click close button
    await page.getByRole('dialog', { name: 'Settings' }).getByRole('button', { name: 'Close' }).click();

    // Settings should be hidden
    await expect(
      page.locator('[data-testid="settings-panel"]')
    ).not.toBeVisible();
  });

  test('should open settings with keyboard shortcut', async ({ page }) => {
    await openTablet(page);

    // Press Ctrl+,
    await page.keyboard.press('Control+,');

    // Settings should be visible
    await expect(page.locator('[data-testid="settings-panel"]')).toBeVisible();
  });

  test('should close settings with Escape', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Press Escape
    await page.keyboard.press('Escape');

    // Settings should be hidden
    await expect(
      page.locator('[data-testid="settings-panel"]')
    ).not.toBeVisible();
  });

  test('should switch to keyboard tab', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Click on Keyboard tab
    await page.getByRole('tab', { name: 'Keyboard' }).click();

    // Keyboard shortcuts content should be visible
    await expect(
      page.locator('[data-testid="settings-keyboard-content"]')
    ).toBeVisible();
  });

  test('should switch to display tab', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Click on Display tab
    await page.getByRole('tab', { name: 'Display' }).click();

    // Display content should be visible (check for checkboxes)
    await expect(page.locator('input[type="checkbox"]').first()).toBeVisible();
  });

  test('should show default server URL', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');
    await page.getByRole('tab', { name: 'Server' }).click();

    // Server URL input should have default value
    const urlInput = page.locator('[data-testid="settings-server-url"]');
    await expect(urlInput).toBeVisible();
    await expect(urlInput).toHaveValue(/localhost:27123/);
  });

  test('should validate server URL', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');
    await page.getByRole('tab', { name: 'Server' }).click();

    // Clear and enter invalid URL
    const urlInput = page.locator('[data-testid="settings-server-url"]');
    await urlInput.fill('not a url');

    // Should show error message
    await expect(page.getByText('Enter a valid host:port or ws:// URL')).toBeVisible();
  });
});

test.describe('Layout Tests', () => {
  test('should display header', async ({ page }) => {
    await openTablet(page);

    // Header should exist
    const header = page.locator('header');
    await expect(header).toBeVisible();
  });

  test('should display footer with version', async ({ page }) => {
    await openTablet(page);

    // Footer should exist with version info
    const footer = page.locator('footer');
    await expect(footer).toBeVisible();
    await expect(footer).toContainText('C123 Penalty Check');
  });

  test('should be responsive on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openTablet(page);

    // Settings button should still be visible
    const settingsButton = page.locator('button[aria-label="Settings"]');
    await expect(settingsButton).toBeVisible();

    // Open settings
    await settingsButton.click();

    // Settings panel should be visible
    await expect(page.locator('[data-testid="settings-panel"]')).toBeVisible();
  });
});

test.describe('Accessibility Tests', () => {
  test('should have proper focus management in settings modal', async ({
    page,
  }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Tab through elements - focus should stay in modal
    await page.keyboard.press('Tab');

    // Active element should be inside settings panel
    const isInsidePanel = await page.evaluate(
      () => document.activeElement?.closest('[data-testid="settings-panel"]') !== null
    );
    expect(isInsidePanel).toBe(true);
  });

  test('settings modal should have proper ARIA attributes', async ({
    page,
  }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Check for dialog role
    const dialog = page.locator('[role="dialog"]');
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
  });

  test('tabs should have proper ARIA attributes', async ({ page }) => {
    await openTablet(page);

    // Open settings
    await page.click('button[aria-label="Settings"]');

    // Check for tablist role
    const tablist = page.locator('[role="tablist"]');
    await expect(tablist).toBeVisible();

    // Check for tab role on tab buttons
    const tabs = page.locator('[role="tab"]');
    await expect(tabs).toHaveCount(3);
  });
});
