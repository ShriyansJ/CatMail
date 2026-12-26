// The website has to tell the truth about the app, and its download has to be the app.
import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http';
import { createHash } from 'node:crypto'; import { existsSync, readFileSync } from 'node:fs'; import { extname, join, resolve } from 'node:path';
import { file } from '../website/build.mjs'; import { launch } from './window.js';
const D = resolve('website'), html = readFileSync(join(D, 'index.html'), 'utf8'), TYPE = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };
test('the models on the website are the ones the app suggests', () => assert.equal(readFileSync(join(D, 'models.js'), 'utf8'), file()));
test('the download matches the fingerprint on the page', { skip: !existsSync(join(D, 'download')) && 'run npm run site first' }, () => assert.ok(html.includes(createHash('sha256').update(readFileSync(join(D, 'download/CatMail-for-Windows.zip'))).digest('hex'))));
test('every local link and file on the page exists', () => { for (const [, u] of html.matchAll(/(?:href|src|srcset)="([^":]+)"/g)) { if (u.startsWith('#')) assert.ok(html.includes(`id="${u.slice(1)}"`), u); else if (!u.startsWith('download/')) assert.ok(existsSync(join(D, u)), u); } });
test('scrolling sorts the pile, and the demo and picker work', async t => {
  const s = http.createServer((q, r) => { try { const p = q.url === '/' ? '/index.html' : q.url, b = readFileSync(join(D, p)); r.writeHead(200, { 'content-type': TYPE[extname(p)] || 'application/octet-stream' }); r.end(b); } catch { r.writeHead(404); r.end(); } }); await new Promise(k => s.listen(0, '127.0.0.1', k)); const B = await launch(); t.after(async () => { await B.close(); s.closeAllConnections(); s.close(); });
  for (const width of [1440, 390]) {
    const p = await B.newPage({ viewport: { width, height: 844 } }), bad = []; p.on('pageerror', e => bad.push(e.message)); p.on('response', r => r.status() >= 400 && bad.push(r.url())); await p.goto(`http://127.0.0.1:${s.address().port}/`);
    const seen = i => p.locator('.rows li').nth(i).evaluate(e => Number(e.style.opacity)); assert.equal(await seen(7), 0);
    await p.evaluate(() => scrollTo({ top: document.querySelector('.story').offsetHeight - innerHeight, behavior: 'instant' })); await p.waitForFunction(() => [...document.querySelectorAll('.rows li')].every(e => e.style.opacity === '1')); assert.ok(await p.locator('[data-say="2"]').isVisible()); assert.ok(!await p.locator('h1').isVisible());
    assert.ok(await p.locator('#send').isDisabled()); await p.click('[data-pick] >> nth=1'); assert.match(await p.locator('.letter').innerText(), /would Tuesday work instead/); await p.click('#send'); assert.match(await p.locator('#sent').innerText(), /nothing was sent/);
    await p.click('[data-pc="8"]'); assert.match(await p.locator('.models li:has(u)').innerText(), /Qwen/); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0); assert.deepEqual(bad, []); await p.close();
  }
});
