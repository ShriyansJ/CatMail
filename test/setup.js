import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { mock } from './mock.js';
export async function start({ connect = true, key = true, root, quit } = {}) {
  const M = await mock(); process.env.CATMAIL_TEST_URL = M.url; process.env.CATMAIL_PLAIN_KEY = '1'; process.env.CATMAIL_SEND_DELAY = '150'; process.env.CATMAIL_PACE ||= '1'; process.env.CATMAIL_HOLD ||= '150'; process.env.CATMAIL_SPECS ||= JSON.stringify({ ram: 16.8e9, cpu: 'Test CPU', cores: 8, gpu: null, vram: 0, disk: 1e12, ok: true }); delete process.env.ANTHROPIC_API_KEY; delete process.env.ANTHROPIC_AUTH_TOKEN;
  const dir = mkdtempSync(join(tmpdir(), 'catmail-test-'));
  const { Vault } = await import('../server/vault.js'), { createApp } = await import('../server/index.js');
  const vault = new Vault(dir), port = 20000 + Math.floor(Math.random() * 30000), app = createApp({ vault, port, root, quit }); await new Promise(k => app.server.listen(port, '127.0.0.1', k));
  const base = `http://127.0.0.1:${port}`, cookie = `catmail=${app.session}`;
  const T = { M, dir, vault, app, port, base, cookie, E: app.engine,
    get: p => fetch(base + p, { headers: { cookie } }), post: (p, b, h = {}) => fetch(base + p, { method: 'POST', headers: { cookie, origin: base, 'content-type': 'application/json', ...h }, body: JSON.stringify(b) }),
    ok: async (p, b) => { const r = b === undefined ? await T.get(p) : await T.post(p, b), j = await r.json(); if (!r.ok) throw new Error(j.error); return j; },
    state: () => T.ok('/api/state'), settle: async () => { for (const b of app.engine.boxes.values()) while (b.running) await b.running; },
    // Waits until every email on its way out has really left or been refused.
    out: async () => { for (let i = 0; i < 400 && (app.engine.outbox.size || app.engine.queue.size); i++) await wait(25); await T.settle(); },
    connect: async (type = 'google') => { const { url } = await T.ok('/api/connect', type === 'google' ? { type, clientId: '1.apps.googleusercontent.com', clientSecret: 's' } : { type, clientId: '11111111-1111-1111-1111-111111111111' }); const st = new URL(url).searchParams.get('state'); const r = await fetch(`${base}/oauth/callback?state=${st}&code=c`); await T.settle(); return { r, url }; },
    stop: () => { app.close(); vault.close(); M.close(); rmSync(dir, { recursive: true, force: true }); } };
  if (key) await T.ok('/api/key', { key: 'sk-ant-' + 'x'.repeat(30) }); if (connect) { connect !== true && connect(M); await T.connect(); } return T;
}
export const wait = ms => new Promise(k => setTimeout(k, ms));
