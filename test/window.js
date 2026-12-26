// Drives the real window in Chrome or Edge. Set SHOTS to a folder to keep screenshots.
import { join } from 'node:path';
import { chromium } from 'playwright-core';
export const launch = () => chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch({ channel: 'msedge' }));
export async function open(T, B, size = { width: 1440, height: 900 }, scheme = 'light') {
  const c = await B.newContext({ viewport: size, colorScheme: scheme }), p = await c.newPage(); p.setDefaultTimeout(6000); p.bad = []; p.on('pageerror', e => p.bad.push(e.message)); p.on('console', m => m.type() === 'error' && p.bad.push(m.text()));
  await p.goto(`${T.base}/?k=${T.app.session}`); await p.waitForSelector('h1').catch(e => { throw new Error(e.message + p.bad.join()); }); p.shot = async n => { if (process.env.SHOTS) { await p.waitForTimeout(400); await p.screenshot({ path: join(process.env.SHOTS, n + '.png') }); } }; return p;
}
export const h1 = p => p.locator('#main h1').first().innerText();
