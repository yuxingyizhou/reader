// Local visual fixtures only. Production RoomScene receives server seats directly.
import { createServer } from 'vite';
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';

const fixtureSeats = [1, 2, 5, 7, 9].map((seatNo, i) => ({
  seatNo, userId: `visual-fixture-${seatNo}`, nickname: ['测试狐狸', '测试小熊', '测试阅读者', '测试休息者', '测试伙伴'][i],
  avatar: i % 2 ? 'bear' : 'fox', state: i === 3 ? 'resting' : 'reading', leaseUntil: '2099-01-01T00:00:00Z',
}));
const html = `<!doctype html><html lang="zh"><head><meta charset="UTF-8"><title>Scene visual fixture</title><style>body{margin:0;background:#f6f3eb;font-family:system-ui}#root{width:1000px;height:700px;margin:auto}small{display:block;text-align:center;color:#948a78;font-size:11px;padding-top:10px}</style></head><body><small>VISUAL TEST FIXTURE · 10 SEATS</small><div id="root"></div><script type="module">
import React from 'react'; import {createRoot} from 'react-dom/client'; import {_roots} from '@react-three/fiber'; import RoomScene from '/src/components/room/RoomScene.tsx';
window.sceneFrameCount=()=>_roots.get(document.querySelector('canvas'))?.store.getState().gl.info.render.frame;
createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(RoomScene,{capacity:10,seats:${JSON.stringify(fixtureSeats)},avatar:'fox',currentUserId:'visual-fixture-1',currentUserBookTint:'#bc8a45',lowPower:new URLSearchParams(location.search).has('low'),onSeat:n=>{document.body.dataset.lastSeat=String(n)}})));
</script></body></html>`;
const server = await createServer({
  configFile: false, root: process.cwd(), server: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'local-scene-fixture', configureServer(vite) {
    vite.middlewares.use(async (request, response, next) => {
      if (!request.url?.startsWith('/scene-visual.html')) return next();
      try { response.setHeader('Content-Type', 'text/html'); response.end(await vite.transformIndexHtml('/scene-visual.html', html)); }
      catch (error) { next(error); }
    });
  }}],
});
let browser;
try {
  await server.listen(); await mkdir('artifacts', { recursive: true });
  const port = server.httpServer.address().port;
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const url = `http://127.0.0.1:${port}/scene-visual.html`;
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.getByTestId('reading-room-scene').waitFor(); await page.waitForTimeout(1200);
  assert.equal(await page.locator('[data-seat-number]').count(), 10);
  assert.equal(await page.locator('[data-occupied="true"]').count(), 5);
  assert.equal(await page.getByRole('button', { name: '座位 1，测试狐狸，正在阅读' }).isDisabled(), true);
  const empty = page.getByRole('button', { name: '座位 3，空位，点击入座' });
  await empty.focus(); await empty.press('Enter');
  assert.equal(await page.evaluate(() => document.body.dataset.lastSeat), '3');
  await page.locator('body').click({ position: { x: 10, y: 10 } });
  await page.screenshot({ path: 'artifacts/scene-ten-seats.png' });
  const startFrame = await page.evaluate(() => window.sceneFrameCount());
  await page.waitForTimeout(1050);
  const frameDelta = await page.evaluate(() => window.sceneFrameCount()) - startFrame;
  assert.ok(frameDelta >= 1 && frameDelta <= 34, `expected capped animation frames, received ${frameDelta}`);
  await page.evaluate(() => document.querySelector('canvas').dispatchEvent(new Event('webglcontextlost', { cancelable: true })));
  await page.getByTestId('room-fallback').waitFor({ state: 'visible' });
  assert.equal(await page.locator('[data-seat-number]').count(), 10);
  await page.getByRole('button', { name: '座位 4，空位，点击入座' }).click();
  assert.equal(await page.evaluate(() => document.body.dataset.lastSeat), '4');
  await page.screenshot({ path: 'artifacts/scene-ten-seats-fallback.png' });
  await page.goto(`${url}?low`, { waitUntil: 'networkidle' });
  await page.getByTestId('reading-room-scene').waitFor(); await page.waitForTimeout(600);
  const lowPowerStart = await page.evaluate(() => window.sceneFrameCount());
  await page.waitForTimeout(600);
  assert.equal(await page.evaluate(() => window.sceneFrameCount()), lowPowerStart);
  assert.deepEqual(errors, []);
  console.log(`PASS: StrictMode 10-seat fixture, keyboard seating, context-loss fallback, capped frames (${frameDelta}/1050ms), idle low-power rendering and console`);
} finally { await browser?.close(); await server.close(); }
