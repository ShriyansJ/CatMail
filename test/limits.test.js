// Google only lets an app read so many emails a minute. A real mailbox hits that limit on the first day.
import test from 'node:test'; import assert from 'node:assert/strict'; import { start, wait } from './setup.js'; import { Pace } from '../server/mail.js';
const many = (n, M) => { for (let i = 0; i < n; i++) M.add('m' + i, 't' + i, 'Shop <s@x.com>', 'News ' + i, 'Hello', { days: i / 20, headers: { 'List-Unsubscribe': '<x>' } }); };
test('a big mailbox arrives completely, even when Google keeps saying slow down', async t => {
  const T = await start({ connect: false, key: false }); t.after(T.stop); many(120, T.M); T.M.quota = { n: 30, ms: 200 }; await T.connect(); const s = await T.state();
  assert.ok(T.M.refused > 0, 'the limit was hit'); assert.equal(s.mail.length, 120); assert.equal(s.status.error, undefined); assert.equal(T.M.got, 120, 'no email was read twice'); assert.ok(T.E.box().acct.cursor);
});
test('emails are shown while the rest is on its way, and a stop halfway loses nothing', async t => {
  const T = await start({ connect: false, key: false }); t.after(T.stop); many(100, T.M); let n = 0; T.M.quota = { n: 1e9, ms: 1 }; const E = T.E, api = E.api.bind(E);
  E.api = b => { const get = api(b); return async (u, o) => { if (/messages\/m/.test(u) && ++n > 60) throw new Error('offline'); return get(u, o); }; }; await T.connect(); let s = await T.state();
  assert.ok(s.mail.length >= 50 && s.mail.length < 100, String(s.mail.length)); assert.match(s.status.error, /Trying again/); assert.ok(!E.box().acct.cursor);
  const before = s.mail.length, read = T.M.got; E.api = api; await T.ok('/api/check', {}); await wait(50); await T.settle(); s = await T.state(); assert.equal(s.mail.length, 100); assert.equal(s.status.error, undefined); assert.equal(T.M.got - read, 100 - before);
});
test('one warning counts once, and the pace recovers', () => { const p = new Pace({ gap: 100, hold: 10 }), t = Date.now(); for (let i = 0; i < 6; i++) p.slow(1, 0, t - 5); assert.equal(Math.round(p.gap), 130); for (let i = 0; i < 40; i++) p.fine(); assert.equal(p.gap, 100); });
