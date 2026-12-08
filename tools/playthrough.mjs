// Automated playthrough: flies the whole game from the title to the ending by pressing real
// keys. The only hook it uses is __game.step(n) to advance time and __game.state() to look.
//   node tools/playthrough.mjs [--shots] [--query "extra=params"]
import { withPage, BASE } from './browser.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2);
const shots = args.includes('--shots');
const qi = args.indexOf('--query');
const extra = qi >= 0 ? '&' + args[qi + 1] : '';
const STEP = 6; // ticks per decision (0.1 s)
const MAX_SECONDS = 15 * 60;

const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return d; };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Approach points per leg: where to fly through before turning onto the target, so the bot
// arrives on a line that is clear of cliffs. [x, z, altitude]
const APPROACH = {
  1: [[-2440, -2430, 150]],
  5: [[-300, -1000, 150], [-1100, -150, 45]],
};

fs.mkdirSync('.playwright-mcp', { recursive: true });
const t0 = Date.now();
let result = 1;

await withPage({ timeout: 240000 }, async (page) => {
  await page.goto(BASE + '?manual=1' + extra, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && (!window.__game.ready || window.__game.ready()), null, { timeout: 60000 });
  const held = new Set();
  const setKeys = async (want) => {
    for (const k of [...held]) if (!want.has(k)) { await page.keyboard.up(k); held.delete(k); }
    for (const k of want) if (!held.has(k)) { await page.keyboard.down(k); held.add(k); }
  };
  const advance = (n) => page.evaluate((n) => { window.__game.step(n); return window.__game.state(); }, n);
  const shot = async (name) => { if (shots) { await page.waitForTimeout(150); await page.screenshot({ path: `.playwright-mcp/play-${name}.png` }); } };

  let s = await advance(1);
  if (s.phase !== 'title') throw new Error('expected title, got ' + s.phase);
  await page.keyboard.press('Space');
  s = await advance(2);
  if (s.phase !== 'play') throw new Error('Space did not start the game');
  console.log('started');

  let lastLeg = -1, wp = 0, lastObj = null, dropHold = 0, lastLog = 0, prevImpactDist = 1e9, lastCrashes = 0;
  while (s.phase === 'play' && s.time < MAX_SECONDS) {
    if (s.leg !== lastLeg) {
      console.log(`t=${s.time.toFixed(1)}s leg ${s.leg} -> ${s.obj.name} (deliveries ${s.deliveries}, crashes ${s.crashes})`);
      if (lastLeg >= 0) await shot(`leg${s.leg}`);
      lastLeg = s.leg; wp = 0; prevImpactDist = 1e9;
    }
    if (s.crashes !== lastCrashes) { console.log(`  crash #${s.crashes} at t=${s.time.toFixed(1)} pos ${s.x.toFixed(0)},${s.y.toFixed(0)},${s.z.toFixed(0)}`); lastCrashes = s.crashes; wp = 0; }
    const want = new Set();
    const o = s.obj;
    // target velocity (for the moving trawler)
    let ovx = 0, ovz = 0;
    if (lastObj && lastObj.name === o.name) { ovx = (o.x - lastObj.x) / (STEP / 60); ovz = (o.z - lastObj.z) / (STEP / 60); }
    lastObj = o;

    let gx = o.x, gz = o.z, galt;
    const dObj = Math.hypot(o.x - s.x, o.z - s.z);
    const wps = APPROACH[s.leg] || [];
    const landing = o.kind === 'land';
    if (wp < wps.length) {
      [gx, gz, galt] = wps[wp];
      if (Math.hypot(gx - s.x, gz - s.z) < 160) wp++;
    } else if (!landing) {
      // lead the target by the sack's fall time
      const lead = s.impact.valid ? s.impact.t : 0;
      gx = o.x + ovx * lead; gz = o.z + ovz * lead;
      // also steer the predicted impact point onto the target, not just the nose
      galt = dObj < 1500 ? o.y + 45 : 300;
    } else {
      galt = dObj < 700 ? -5 : 40;
    }
    if (wp < wps.length && galt == null) galt = 300;

    if (s.crashed) { await setKeys(want); s = await advance(STEP); continue; }

    if (s.onWater) {
      if (landing && dObj < 400) {
        want.add('KeyC'); // let her settle and slow
      } else {
        want.add('ShiftLeft');
        if (s.speed > 31) want.add('KeyS');
      }
      const err = angDiff(Math.atan2(-(gx - s.x), -(gz - s.z)), s.yaw);
      if (!landing) { if (err > 0.05) want.add('KeyA'); else if (err < -0.05) want.add('KeyD'); }
    } else {
      const desYaw = Math.atan2(-(gx - s.x), -(gz - s.z));
      const err = angDiff(desYaw, s.yaw);
      const wantRoll = clamp(-err * 2.2, -1.1, 1.1);
      if (s.roll < wantRoll - 0.07) want.add('KeyD');
      else if (s.roll > wantRoll + 0.07) want.add('KeyA');
      let wantPitch = clamp((galt - s.y) * 0.012, -0.32, 0.4);
      if (landing && dObj < 700) {
        want.add('KeyC');
        wantPitch = s.y > 12 ? -0.12 : -0.035;
      }
      if (s.pitch < wantPitch - 0.025) want.add('KeyS');
      else if (s.pitch > wantPitch + 0.025) want.add('KeyW');
      if (Math.abs(err) < 0.3 && !landing && dObj > 900 && s.boost > 0.3) want.add('ShiftLeft');
      if (!landing && dObj < 500 && wp >= wps.length) want.add('KeyC'); // slow for the drop, like a player would

      // drop when the predicted impact is on the target, or as close as it is going to get
      if (!landing && s.impact.valid && dropHold <= 0 && wp >= wps.length) {
        const d = s.impact.dist;
        if (d < 5 || (d < 14 && d > prevImpactDist)) {
          await setKeys(want);
          await page.keyboard.press('Space');
          dropHold = 40;
          console.log(`  drop at t=${s.time.toFixed(1)} predicted miss ${d.toFixed(1)} m, alt ${s.y.toFixed(0)}`);
        }
        prevImpactDist = d;
      }
    }
    dropHold--;
    await setKeys(want);
    s = await advance(STEP);
    if (s.time - lastLog > 30) { lastLog = s.time; console.log(`  t=${s.time.toFixed(0)} pos ${s.x.toFixed(0)},${s.y.toFixed(0)},${s.z.toFixed(0)} spd ${s.speed.toFixed(0)} d=${dObj.toFixed(0)}`); }
  }
  await setKeys(new Set());
  console.log(`end: phase=${s.phase} t=${s.time.toFixed(1)}s deliveries=${s.deliveries} crashes=${s.crashes}`);
  if (s.phase !== 'ending') throw new Error('did not reach the ending');
  s = await advance(360);
  await page.waitForTimeout(300);
  const endingShown = await page.evaluate(() => !document.getElementById('ending').classList.contains('hidden') && document.getElementById('ending').textContent.length > 20);
  await page.screenshot({ path: '.playwright-mcp/play-ending.png' });
  if (!endingShown) throw new Error('ending screen is not showing');
  if (s.deliveries !== 5) throw new Error('expected 5 deliveries, got ' + s.deliveries);
  console.log(`PASS in ${((Date.now() - t0) / 1000).toFixed(1)} s wall, game time ${s.time.toFixed(1)} s`);
  result = 0;
}).catch((e) => { console.error('FAIL:', e.message); });
process.exit(result);
