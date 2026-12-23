const fs = require('fs');
fs.mkdirSync('artifacts', { recursive: true });
const path = require('path'),
  assert = require('node:assert/strict');
const css = [...fs.readFileSync('src/app/layout.tsx', 'utf8').matchAll(/import '(.+?css)'/g)]
  .map((m) => fs.readFileSync(path.resolve('src/app', m[1]), 'utf8'))
  .join('\n');
const code = `
import React from 'react'
import {createRoot} from 'react-dom/client'
import RoomPicker from './src/components/room/RoomPicker'
import Search from './src/components/reader/ReaderSearch'
import Import from './src/components/bookshelf/ImportDialog'
import {useRoomTheme} from './src/components/room/immortals/Theme'
import {mount} from './src/components/room/immortals/view'
import {seatedReader} from './src/components/room/immortals/seatedReader'
window.turns=(avatar,state,reduced)=>{
 const reader=seatedReader()
 reader.update({avatar,state})
 const sheet=reader.root.children.find(c=>c.geometry?.type==='PlaneGeometry')
 reader.animate(.825,0,reduced)
 const lifted=sheet.visible&&sheet.geometry.attributes.position.getY(18)>.5
 reader.animate(2,0,reduced)
 const flat=!sheet.visible
 reader.update(undefined)
 return [lifted,flat,reader.root.visible]
}
import {Vector3} from 'three'
const rooms=[{id:'2',name:'朋友的书房',capacity:2,occupied:1},{id:'6',name:'开放的书房',capacity:6,occupied:0}]
function Lobby(){const theme=useRoomTheme();return <RoomPicker rooms={rooms} mine={rooms.slice(0,1)} gardens={theme.enabled} choose={theme.choose} soloRoomId="1"/>}
const root=createRoot(document.querySelector('#ui'))
window.show=k=>root.render(k===1?<Lobby/>:k===2?<div className="room-book-reader" style={{width:400}}><Search/></div>:k===3?<Import userId="test"/>:null)
window.moves=[]
window.start=n=>{window.v?.dispose();window.v=mount(document.querySelector('#host'),n,true,i=>moves.push(i))}
window.xy=i=>{let [x,y,z]=v.seats[i-1],p=new Vector3(x,y+.13,z).project(v.cam),r=v.renderer.domElement.getBoundingClientRect();return [r.left+r.width*(1+p.x)/2,r.top+r.height*(1-p.y)/2]}
`;
const out = require('esbuild').buildSync({
  stdin: { contents: code, resolveDir: process.cwd(), loader: 'tsx' },
  define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
  bundle: true,
  write: false,
  outdir: 'memory',
  jsx: 'automatic',
  format: 'iife',
  loader: { '.module.css': 'local-css' },
  logLevel: 'silent',
});
(async () => {
  const b = await require('@playwright/test').chromium.launch({
    channel: process.env.BROWSER_CHANNEL || undefined,
    args: ['--enable-unsafe-swiftshader'],
  });
  try {
    const p = await b.newPage({ viewport: { width: 1320, height: 840 } });
    p.setDefaultTimeout(5500);
    const errors = [];
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route('http://localhost:3339/**', (r) => {
      const url = new URL(r.request().url());
      if (url.pathname === '/api/session')
        return r.fulfill({ json: { user: { id: 'test', isAnonymous: false } } });
      if (url.pathname.startsWith('/api/')) return r.fulfill({ json: {} });
      if (url.pathname.startsWith('/images/rooms/')) return r.fulfill({ path: 'public' + url.pathname });
      return r.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><div id="ui"></div><div id="host" style="width:1240px;height:780px;margin:auto"></div>',
      });
    });
    await p.goto('http://localhost:3339/');
    await p.addStyleTag({ content: css });
    for (const f of out.outputFiles)
      if (f.path.endsWith('.css')) await p.addStyleTag({ content: f.text });
      else await p.addScriptTag({ content: f.text });
    const shot = async (id, name) => p.locator(id).screenshot({ path: 'artifacts/live-' + name + '.png' });
    for (const avatar of ['fox', 'rabbit', 'dog', 'sheep', 'panda', 'bear']) {
      for (const state of ['reading', 'resting', 'prompt'])
        for (const reduced of [false, true]) {
          assert.deepEqual(await p.evaluate((args) => turns(...args), [avatar, state, reduced]), [
            state === 'reading' && !reduced,
            true,
            false,
          ]);
        }
    }
    await p.evaluate(() => show(1));
    for (const n of [1, 2, 6]) {
      const card = p.locator('.lobby-room-card').nth([1, 2, 6].indexOf(n));
      await card.locator('[aria-pressed]').last().click();
      assert.equal(await card.locator('img').getAttribute('src'), '/images/rooms/garden-' + n + '.webp');
    }
    await p.waitForTimeout(400);
    await shot('.room-lobby', 'lobby');
    await p.evaluate(() => show(2));
    await p.fill('input', '长安');
    assert.equal(
      await p
        .locator('.reader-search-form')
        .evaluate(
          (f) => Math.abs(f.querySelector('input').offsetTop - f.querySelector('button').offsetTop) < 3,
        ),
      true,
    );
    await shot('#ui', 'search');
    await p.evaluate(() => show(3));
    await shot('.import-tabs', 'tabs');
    await p.evaluate(() => show(0));
    await p.waitForTimeout(200);
    for (const n of [1, 2, 6]) {
      await p.evaluate((n) => {
        start(n);
        v.syncSeats(
          Array.from({ length: n }, (_, i) => ({
            seatNo: i + 1,
            avatar: ['fox', 'rabbit', 'panda', 'dog', 'sheep', 'bear'][i],
            state: 'reading',
          })),
        );
      }, n);
      await p.waitForTimeout(600);
      await shot('#host', 'garden' + n);
      if (n === 1) continue;
      const xy = (i) => p.evaluate((i) => xy(i), i);
      await p.mouse.click(...(await xy(1)));
      await p.evaluate(() => v.syncSeats([{ seatNo: 1, state: 'reading', avatar: 'fox' }]));
      let [x, y] = await xy(2);
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + 75, y, { steps: 4 });
      await p.mouse.up();
      await p.waitForTimeout(800);
      assert.deepEqual(await p.evaluate(() => moves), []);
      for (let i = 2; i <= n; i++) await p.mouse.click(...(await xy(i)));
      assert.deepEqual(
        await p.evaluate(() => moves),
        Array.from({ length: n - 1 }, (_, j) => j + 2),
      );
      await p.evaluate(() => {
        moves.length = 0;
        v.syncSeats([{ seatNo: 2, avatar: 'panda', state: 'resting' }]);
      });
      await p.mouse.click(...(await xy(2)));
      await p.mouse.click(...(await xy(1)));
      assert.deepEqual(await p.evaluate(() => moves.splice(0)), [1]);
      console.log(n, 'passed');
    }
    assert.deepEqual(errors, []);
  } finally {
    await b.close();
  }
})();
