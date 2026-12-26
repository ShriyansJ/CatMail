import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { readFileSync } from 'node:fs'; import { join } from 'node:path';
import { start } from './setup.js';
const raw = (port, path, headers) => new Promise(k => http.get({ host: '127.0.0.1', port, path, headers }, r => { r.resume(); k(r.statusCode); }));
test('the local server and its storage', async t => {
  const T = await start({ connect: M => M.add('a1', 't1', 'Ann <ann@x.com>', 'Secret plan', 'Can you come? topsecretword', { html: '<p>Can you come? topsecretword</p><script>alert(1)</script>', file: 'plan.pdf' }) }); t.after(T.stop);
  await t.test('needs the session cookie', async () => { assert.equal((await fetch(T.base + '/api/state')).status, 401); assert.equal((await fetch(T.base + '/?k=wrong')).status, 403); });
  await t.test('refuses other host names', async () => assert.equal(await raw(T.port, '/api/state', { host: 'evil.com', cookie: T.cookie }), 403));
  await t.test('refuses posts from other sites', async () => { assert.equal((await T.post('/api/act', {}, { origin: 'https://evil.com' })).status, 403); assert.equal((await T.post('/api/act', {}, { 'content-type': 'text/plain' })).status, 403); });
  await t.test('cannot read files outside the app', async () => { for (const p of ['/..%2fpackage.json', '/fonts/..%2f..%2fpackage.json', '/../server/vault.js']) assert.equal((await T.get(p)).status, 404); });
  await t.test('never gives secrets to the window', async () => { const s = JSON.stringify(await T.state()); for (const x of ['sk-ant-', 'refresh', '"rt"', 'at1', 'googleusercontent', 'tokens']) assert.ok(!s.includes(x), x); });
  await t.test('keeps mail and keys encrypted on disk', () => { for (const f of ['catmail.db', 'catmail.db-wal']) { const d = readFileSync(join(T.dir, f), 'latin1'); for (const x of ['topsecretword', 'ann@x.com', 'sk-ant-', 'Secret plan']) assert.ok(!d.includes(x), f + x); } });
  await t.test('original emails are sandboxed', async () => { const r = await T.get('/api/html?id=a1'), c = r.headers.get('content-security-policy'); assert.match(c, /default-src 'none'/); assert.match(c, /sandbox/); assert.ok(!/allow-scripts|https:/.test(c)); });
  await t.test('attachments download instead of opening', async () => { const r = await T.get('/api/file?id=a1&i=0'); assert.match(r.headers.get('content-disposition'), /^attachment/); assert.equal(await r.text(), '%PDF-'); });
  await t.test('sign-in links work once and only with the right state', async () => assert.equal((await fetch(T.base + '/oauth/callback?state=x&code=c')).status, 400));
  await t.test('settings are checked', async () => { assert.equal((await T.post('/api/settings', { picture: 'data:text/html;base64,AAAA' })).status, 400); assert.equal((await T.post('/api/key', { key: 'hello' })).status, 400); assert.equal((await T.post('/api/key', { key: 'sk-ant-bad' + 'x'.repeat(20) })).status, 400); });
});
