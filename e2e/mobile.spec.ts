import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';

test.use({
  viewport: { width: 844, height: 390 },
  hasTouch: true,
  isMobile: true,
});

test('shows 44px+ landscape twin-stick controls, non-overlapping menu, serves on tap, and exposes valid PWA manifest & SW', async ({
  page,
  request,
}) => {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];

  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });

  await page.goto('/');

  const landing = page.locator('#landing-screen');
  await expect(landing).toBeVisible();
  const guestBtn = page.locator('#landing-guest-btn');
  await expect(guestBtn).toBeVisible();
  const guestBox = await guestBtn.boundingBox();
  expect(guestBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await guestBtn.tap();
  await expect(landing).toBeHidden();

  const mobileControls = page.locator('#mobile-controls');
  await expect(mobileControls).toBeVisible();
  await expect(page.locator('.controls-legend')).toBeHidden();

  // Verify compact menu button does not overlap scoreboard on mobile landscape
  const menuBtn = page.locator('#menu-toggle-btn');
  const scoreboard = page.locator('#scoreboard');
  await expect(menuBtn).toBeVisible();
  await expect(scoreboard).toBeVisible();
  const menuBox = await menuBtn.boundingBox();
  const scoreBox = await scoreboard.boundingBox();
  expect(menuBox).not.toBeNull();
  expect(scoreBox).not.toBeNull();
  if (menuBox && scoreBox) {
    expect(menuBox.x + menuBox.width).toBeLessThan(scoreBox.x);
  }

  // Toggle compact menu drawer open and verify selectors become visible
  await menuBtn.tap();
  await expect(page.locator('#top-left-bar')).toBeVisible();
  await menuBtn.tap();

  for (const selector of [
    '#touch-joystick',
    '#btn-kick',
    '#kick-knob',
    '#btn-trap',
    '#btn-jump',
    '#btn-dive',
  ]) {
    const el = page.locator(selector);
    await expect(el).toBeVisible();
    const box = await el.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
  }

  await page.keyboard.press('F3');
  const debugOverlay = page.locator('#debug-overlay');
  await expect(debugOverlay).toBeVisible();

  await page.locator('#btn-kick').tap();
  await expect(debugOverlay).toContainText('SERVE_TOSS');

  // Verify PWA manifest & service worker build artifacts
  const manifestRes = await request.get('/manifest.webmanifest');
  expect(manifestRes.status()).toBe(200);
  const manifest = (await manifestRes.json()) as {
    name: string;
    display: string;
    icons: readonly { src: string }[];
  };
  expect(manifest.name).toBe('Cầu Mây 3D');
  expect(manifest.display).toBe('fullscreen');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

  const swPath = path.resolve(process.cwd(), 'apps/client/dist/sw.js');
  expect(fs.existsSync(swPath)).toBe(true);

  expect(pageErrors).toEqual([]);
  expect(consoleErrors).toEqual([]);
});
