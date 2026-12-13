import { expect, test } from '@playwright/test';

test('renders Cầu Mây 3D court, advances sim ticks, and handles serve toss input', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto('/');

  const canvas = page.locator('#game-canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(box?.width ?? 0).toBeGreaterThan(200);
  expect(box?.height ?? 0).toBeGreaterThan(200);

  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#landing-guest-btn')).toBeVisible();
  await page.locator('#landing-guest-btn').click();

  await expect(page.locator('#landing-screen')).toBeHidden();
  await expect(page.locator('#scoreboard')).toBeVisible();

  const debugOverlay = page.locator('#debug-overlay');
  await expect(debugOverlay).toBeHidden();

  await page.keyboard.press('F3');
  await expect(debugOverlay).toBeVisible();
  await expect(debugOverlay).toContainText(/Tick:\s*[1-9]\d*/);

  // Trigger serve toss via canvas click and verify transition to SERVE_TOSS
  await canvas.click();
  await expect(debugOverlay).toContainText('SERVE_TOSS');

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
