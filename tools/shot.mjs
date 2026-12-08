// Take a screenshot of any game state in a few seconds.
//   node tools/shot.mjs <name> "<query>" [--steps N] [--wait ms] [--w 1280] [--h 720] [--eval "js"] [--touch]
//                       [--keys "Space,ShiftLeft:4000,KeyS:1500"]  real time: press, or hold for ms, in order
// The query is the page's test parameters, for example "leg=3&tod=0.6".
import { withPage, BASE } from './browser.mjs';
import fs from 'node:fs';

const args = process.argv.slice(2);
const name = args[0] || 'shot';
const query = args[1] && !args[1].startsWith('--') ? args[1] : '';
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const steps = +opt('steps', 0), wait = +opt('wait', 600), w = +opt('w', 1280), h = +opt('h', 720);
const evalJs = opt('eval', null);

fs.mkdirSync('.playwright-mcp', { recursive: true });
const t0 = Date.now();
await withPage({ width: w, height: h, touch: args.includes('--touch') }, async (page) => {
  const url = BASE + '?' + query + (steps ? '&manual=1' : '');
  console.log('open', url);
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__game && (!window.__game.ready || window.__game.ready()), null, { timeout: 30000 });
  if (steps) await page.evaluate((n) => window.__game.step(n), steps);
  for (const k of (opt('keys', '') || '').split(',').filter(Boolean)) {
    const [key, ms] = k.split(':');
    if (ms) { await page.keyboard.down(key); await page.waitForTimeout(parseFloat(ms)); if (!k.endsWith('!')) await page.keyboard.up(key); }
    else { await page.keyboard.press(key); await page.waitForTimeout(150); }
  }
  if (evalJs) console.log('eval:', JSON.stringify(await page.evaluate(evalJs)));
  await page.waitForTimeout(wait);
  const info = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
    return { fps: Math.round(window.__game.fps()), gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?', s: window.__game.state().phase };
  });
  const file = `.playwright-mcp/${name}.png`;
  await page.screenshot({ path: file });
  console.log('saved', file, JSON.stringify(info), `${Date.now() - t0} ms`);
});
