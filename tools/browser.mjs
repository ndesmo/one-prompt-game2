// Shared by the test tools: open the system Chrome headless with the GPU on, always close it.
import { chromium } from 'playwright-core';

export const BASE = process.env.GAME_URL || 'http://localhost:5273/';

export async function withPage(opts, fn) {
  const { width = 1280, height = 720, timeout = 90000, touch = false } = opts;
  let browser;
  const killer = setTimeout(async () => {
    console.error('TIMEOUT: closing browser');
    try { await browser?.close(); } catch {}
    process.exit(2);
  }, timeout);
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required', '--mute-audio'],
    });
    const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, hasTouch: touch, isMobile: touch });
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[page ${m.type()}]`, m.text()); });
    page.on('pageerror', (e) => console.log('[page exception]', e.message));
    return await fn(page);
  } finally {
    clearTimeout(killer);
    try { await browser?.close(); } catch {}
  }
}
