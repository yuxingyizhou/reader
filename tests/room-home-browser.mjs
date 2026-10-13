// Check the built homepage in an isolated local Worker and local D1 database.
import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
import { startLocalCloudflare } from './cloudflare-local.mjs';

const server = await startLocalCloudflare();
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const width of [1510, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(server.base, { waitUntil: 'networkidle' });
    await page.locator('.hero-scene canvas').waitFor();
    await page.waitForTimeout(600);
    const layout = await page.evaluate(() => {
      const stage = document.querySelector('.hero-scene').getBoundingClientRect();
      const canvas = document.querySelector('.hero-scene canvas').getBoundingClientRect();
      const caption = document.querySelector('.scene-caption').getBoundingClientRect();
      const audio = document.querySelector('.scene-audio').getBoundingClientRect();
      const music = document.querySelector('.music-dock').getBoundingClientRect();
      return {
        stageLeft: stage.left, stageRight: stage.right, width: innerWidth,
        canvasBottom: canvas.bottom, captionTop: caption.top,
        captionBottom: caption.bottom, audioTop: audio.top, musicWidth: music.width, musicHeight: music.height,
      };
    });
    assert.ok(layout.stageLeft >= 0 && layout.stageRight <= layout.width);
    assert.ok(layout.canvasBottom <= layout.captionTop, 'home caption must sit below the room canvas');
    assert.ok(layout.captionBottom <= layout.audioTop, 'environment audio must not cover the caption');
    if (width < 650) assert.ok(layout.musicWidth <= 52 && layout.musicHeight <= 52, 'idle music shortcut must not obscure a large part of the room');
    await page.screenshot({ path: `artifacts/room-home-${width}.png`, fullPage: true });
    await page.locator('.music-open').click();
    await page.locator('.music-panel').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.music-panel').waitFor({ state: 'hidden' });
  }
  assert.deepEqual(errors, []);
  console.log('PASS: actual built homepage room, caption and audio placement on desktop and mobile');
} finally {
  await browser?.close();
  await server.stop();
}
