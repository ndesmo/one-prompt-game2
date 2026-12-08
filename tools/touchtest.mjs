// Phone-size check of the touch controls with real touch events (through the browser's input pipeline):
// tap to start, hold BOOST to take off, steer with a thumb drag, press DROP, then steer by tilt
// using synthetic device-orientation events (a real phone's sensors are not available here).
import { withPage, BASE } from './browser.mjs';
import fs from 'node:fs';

fs.mkdirSync('.playwright-mcp', { recursive: true });
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(ok ? 'ok  ' : 'FAIL', name, detail); };

await withPage({ width: 844, height: 390, touch: true, timeout: 80000 }, async (page) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && window.__game.ready(), null, { timeout: 30000 });
  const cdp = await page.context().newCDPSession(page);
  const touches = new Map();
  const send = async (type) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...touches.entries()].map(([id, p]) => ({ id, x: p.x, y: p.y })) });
  const down = async (id, x, y) => { touches.set(id, { x, y }); await send('touchStart'); };
  const move = async (id, x, y) => { touches.set(id, { x, y }); await send('touchMove'); };
  const up = async (id) => { touches.delete(id); await send(touches.size ? 'touchMove' : 'touchEnd'); };
  const centre = async (sel) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height }; }, sel);
  const st = () => page.evaluate(() => ({ ...window.__game.state(), sacks: window.__game.sim.sacks.length, cls: document.body.className }));

  await down(1, 420, 200); await up(1);
  await page.waitForTimeout(400);
  let s = await st();
  check('tap starts the game and switches to touch layout', s.phase === 'play' && s.cls.includes('touch'), s.phase + ' / ' + s.cls);

  for (const b of ['#btnDrop', '#btnBoost', '#btnSlow']) {
    const r = await centre(b);
    check(`${b} is thumb sized`, r.w >= 60 && r.h >= 60, `${Math.round(r.w)} x ${Math.round(r.h)} px`);
  }

  const boost = await centre('#btnBoost');
  await down(2, boost.x, boost.y);
  await page.waitForTimeout(7000);
  s = await st();
  check('holding BOOST takes off without touching pitch', !s.onWater && s.y > 3, `y=${s.y.toFixed(1)} speed=${s.speed.toFixed(0)}`);
  await up(2);

  await down(3, 200, 240);
  for (let i = 1; i <= 6; i++) { await move(3, 200 + i * 10, 240); await page.waitForTimeout(30); }
  await page.waitForTimeout(900);
  s = await st();
  check('dragging the left thumb right banks right', s.roll > 0.4, `roll=${s.roll.toFixed(2)}`);
  await page.screenshot({ path: '.playwright-mcp/touch-play.png' });
  await up(3);
  await page.waitForTimeout(900);

  const drop = await centre('#btnDrop');
  await down(4, drop.x, drop.y); await up(4);
  await page.waitForTimeout(300);
  s = await st();
  check('DROP releases a sack', s.sacks >= 1, `sacks=${s.sacks}`);

  // tilt: level first, then 18 degrees of steering-wheel turn to the left, on whichever axis this screen orientation uses
  const ang = await page.evaluate(() => (screen.orientation && screen.orientation.angle) || 0);
  const ev = (roll) => page.evaluate(([a, r]) => {
    const o = a === 90 ? { beta: r, gamma: 40 } : a === 270 ? { beta: -r, gamma: -40 } : { beta: 40, gamma: r };
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, ...o }));
  }, [ang, roll]);
  await ev(0);
  await page.waitForTimeout(200);
  await ev(-18);
  await page.waitForTimeout(1000);
  s = await st();
  check('tilting left banks left (synthetic sensor events, screen angle ' + ang + ')', s.roll < -0.3, 'roll=' + s.roll.toFixed(2));
  await ev(0);
});
const ok = results.every(Boolean);
console.log(ok ? 'TOUCH PASS' : 'TOUCH FAIL');
process.exit(ok ? 0 : 1);
