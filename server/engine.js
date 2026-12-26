import { randomUUID, randomBytes, createHash } from 'node:crypto';
import { Table } from './vault.js';
import { Ai, AiError, CATS, MODELS } from './ai.js';
import { Local } from './local.js';
import { sample } from './sample.js';
import * as google from './google.js';
import * as microsoft from './microsoft.js';
import { Pace, call, HttpError, ownText, pool, reSubject, validEmail } from './mail.js';

const DAY = 864e5, PROVIDERS = { google, microsoft };
const pad = n => String(n).padStart(2, '0');
export const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const when = ts => { const d = new Date(ts); return `${d.toLocaleDateString('en-GB', { weekday: 'long' })} ${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const parseDue = s => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(s || ''); return m ? +new Date(+m[1], m[2] - 1, +m[3], m[4] ? +m[4] : 23, m[5] ? +m[5] : 59) : null; };
const clip = (s, n) => s.length <= n ? s : s.slice(0, n) + ' [cut, the email continues]';
export class UserError extends Error {}
const BOT = /(^|[._-])(no-?reply|donotreply|notifications?|mailer|news(letter)?|info|support|billing|receipts?|alerts?|updates?|orders?|hello|team|service)([._+-]|@|$)/i;
const isOrg = m => m.list || BOT.test(m.from.email.split('@')[0] + '@');

// Used until Claude has looked at an email, and for older mail that is not worth paying to analyse.
export function rules(m) {
  const s = (m.subject + ' ' + m.snippet).toLowerCase(), has = r => r.test(s);
  if (has(/\b(receipt|invoice|payment|refund|subscription|renews?|statement|bill)\b/)) return 'Payments';
  if (has(/\b(order|shipped|delivery|delivered|tracking|parcel|dispatch|return label)\b/)) return 'Shopping';
  if (has(/\b(sign-?in|log-?in|security|verification|verify|password|code|alert|maintenance)\b/)) return 'Notifications';
  if (/\.(edu|ac\.[a-z]{2})$/.test(m.from.email)) return 'University / Work';
  if (m.list) return has(/\b(sale|off|offer|deal|discount|save|free|ends (today|tonight|soon))\b|%/) ? 'Promotions' : 'Newsletters';
  return isOrg(m) ? 'Notifications' : 'Social';
}

export class Box {
  constructor(vault, acct) {
    this.acct = acct; const v = acct.type === 'sample' ? null : vault;
    for (const k of ['msgs', 'ai', 'sent', 'drafts', 'state', 'mine', 'learn']) this[k] = new Table(v, acct.id, k);
    this.status = { phase: 'idle' }; this.writing = new Set(); this.stuck = new Map(); this.dirty = true;
    if (acct.type === 'sample') this.seed();
  }
  seed() {
    const s = sample(); this.tones = s.tones;
    for (const m of s.msgs) this.msgs.set(m.id, m);
    for (const k of ['ai', 'sent', 'drafts']) for (const [i, v] of Object.entries(s[k])) this[k].set(i, v);
    for (const l of s.learn) this.learn.set(l.id, l);
  }
  mine_(m) { return m.f.sent || m.from.email === this.acct.email; }
  threads() {
    if (!this.dirty) return this.cache;
    const by = new Map();
    for (const m of this.msgs.values()) { if (m.f.trash || m.f.spam || m.f.draft) continue; by.has(m.tid) ? by.get(m.tid).push(m) : by.set(m.tid, [m]); }
    this.cache = new Map([...by].map(([tid, l]) => { l.sort((a, b) => a.ts - b.ts); return [tid, { tid, all: l, last: l.at(-1), lastIn: l.findLast(m => !this.mine_(m)) }]; }));
    this.dirty = false; return this.cache;
  }
  st(tid) { return this.state.get(tid) || {}; }
  patch(tid, o) { const prev = this.state.get(tid); this.state.set(tid, { ...prev, ...o }); return () => prev ? this.state.set(tid, prev) : this.state.delete(tid); }
  cat(t) { const m = t.lastIn || t.last; return this.st(t.tid).cat || this.ai.get(m.id)?.cat || this.learned(m) || rules(m); }
  learned(m) { return this.learn.values().filter(l => l.kind === 'cat' && l.from === m.from.email).at(-1)?.to; }
  // What the person sees in Inbox: 'needs', 'unsure' or null.
  verdict(t) {
    const m = t.lastIn; if (!m || t.last !== m || !m.f.inbox) return null;
    const s = this.st(t.tid), a = this.ai.get(m.id);
    if (s.handled === m.id) return null;
    if (s.needs?.id === m.id) return s.needs.v ? 'needs' : null;
    if (!a) return null;
    if (!a.sure) return 'unsure';
    return a.needs || (a.remind && ymd() >= a.remind) ? 'needs' : null;
  }
  level(t) {
    const m = t.lastIn, s = this.st(t.tid), a = this.ai.get(m.id);
    if (s.level?.id === m.id) return s.level.v;
    const due = parseDue(a?.due); // An important email becomes urgent on its last day.
    return a?.level === 'important' && due && due - Date.now() < DAY ? 'urgent' : a?.level || 'important';
  }
}

export class Engine {
  constructor(vault, { notify = () => {}, port = 0 } = {}) {
    this.vault = vault; this.notify = notify; this.port = port; this.boxes = new Map(); this.undos = new Map(); this.outbox = new Map(); this.oauth = new Map(); this.aiError = null;
    this.set = new Table(vault, '', 'settings'); this.accounts = new Table(vault, '', 'accounts'); this.use = new Table(vault, '', 'usage'); this.queue = new Table(vault, '', 'outbox');
    this.local = new Local(vault.dir, { notify: x => this.notify(x) }); this.local.model = this.settings.localModel;
    this.ai = new Ai(() => this.settings, { today: () => this.use.get(ymd())?.usd || 0, add: n => this.use.set(ymd(), { usd: (this.use.get(ymd())?.usd || 0) + n }) }, this.local);
    for (const a of this.accounts.values()) this.boxes.set(a.id, new Box(vault, a));
    // Mail that was waiting to go out when the app closed is never sent later by surprise. It comes back as a draft.
    for (const [id, o] of this.queue.entries()) { this.boxes.get(o.acct)?.mine.set(id, { id, to: o.to.map(a => a.email).join(', '), subject: o.subject, text: o.text, tid: o.tid || null, ts: Date.now(), unsent: true }); this.queue.delete(id); }
  }
  get settings() { return { name: '', picture: null, theme: 'system', brain: 'local', localModel: null, localWant: null, asked: false, autoUpdate: true, model: 'claude-opus-5-6', dailyLimit: 2, apiKey: '', active: null, side: true, ...this.set.get('main') }; }
  save(o) { this.set.set('main', { ...this.settings, ...o }); this.notify(); }
  box(id = this.settings.active) { return this.boxes.get(id) || null; }
  need() { const b = this.box(); if (!b) throw new UserError('Connect an email account first'); return b; }
  thread(b, tid) { const t = b.threads().get(tid); if (!t) throw new UserError('That email is no longer here'); return t; }
  undoable(fn) { const id = randomUUID(); this.undos.set(id, fn); setTimeout(() => this.undos.delete(id), 60000).unref(); return { undo: id }; }
  async undo(id) { const fn = this.undos.get(id); if (!fn) throw new UserError('Too late to undo that'); this.undos.delete(id); await fn(); this.notify(); }

  // ---- accounts
  openSample() { if (!this.boxes.has('sample')) this.boxes.set('sample', new Box(null, { id: 'sample', type: 'sample', email: 'sam@example.com', name: 'Sam Reyes', picture: null })); this.save({ active: 'sample' }); }
  startConnect({ type, clientId, clientSecret, reconnect }) {
    const P = PROVIDERS[type]; if (!P) throw new UserError('Pick Gmail or Outlook');
    const client = reconnect ? this.accounts.get(reconnect)?.client : { id: String(clientId || '').trim(), secret: String(clientSecret || '').trim() };
    if (!client?.id) throw new UserError('Paste the client ID first');
    if (type === 'google' && !/\.apps\.googleusercontent\.com$/.test(client.id)) throw new UserError('That does not look like a Google client ID. It ends in .apps.googleusercontent.com');
    if (type === 'google' && !client.secret) throw new UserError('Paste the client secret too');
    if (type === 'microsoft' && !/^[0-9a-f-]{36}$/i.test(client.id)) throw new UserError('That does not look like an Application (client) ID. It has 36 letters, numbers and dashes');
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url');
    this.oauth.set(state, { type, client, verifier, at: Date.now() });
    return { url: P.authUrl({ client, port: this.port, state, challenge: createHash('sha256').update(verifier).digest('base64url') }) };
  }
  async finishConnect({ state, code, error }) {
    const o = this.oauth.get(state); this.oauth.delete(state);
    if (!o || Date.now() - o.at > 15 * 60000) throw new UserError('This sign-in has expired. Start again from CatMail');
    if (error || !code) throw new UserError(error === 'access_denied' ? 'You chose not to allow access, so nothing was connected' : `The sign-in did not finish: ${error || 'no code'}`);
    const P = PROVIDERS[o.type], tokens = await P.exchange({ client: o.client, port: this.port, code, verifier: o.verifier });
    if (!tokens.refresh) throw new UserError('The sign-in worked but gave no lasting access. Try again');
    const get = (url, opt = {}) => call(url, { ...opt, headers: { ...opt.headers, authorization: 'Bearer ' + tokens.access } });
    const p = await P.profile(get), id = `${o.type}:${p.email}`;
    if (p.picture && /^https:\/\/[\w.-]+\.googleusercontent\.com\//.test(p.picture)) p.picture = await call(p.picture).then(async r => `data:${r.headers.get('content-type')};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`).catch(() => null);
    if (p.picture && !/^data:image\/(png|jpeg|webp|gif);base64,/.test(p.picture)) p.picture = null;
    const acct = this.accounts.set(id, { ...this.accounts.get(id), id, type: o.type, ...p, client: o.client, tokens, error: null });
    const b = this.boxes.get(id); if (b) b.acct = acct; else this.boxes.set(id, new Box(this.vault, acct));
    this.boxes.delete('sample'); this.save({ active: id }); this.run(id); return acct;
  }
  disconnect(id) {
    if (id === 'sample') this.boxes.delete('sample');
    else { this.accounts.delete(id); this.boxes.delete(id); this.vault.wipe(id); }
    if (this.settings.active === id) this.save({ active: this.accounts.values()[0]?.id || null }); else this.notify();
  }
  // A signed fetch for one account that renews its access when needed.
  api(b) {
    const P = PROVIDERS[b.acct.type];
    const renew = async () => {
      b.renewing ??= P.refresh(b.acct.client, b.acct.tokens).then(tokens => this.touch(b, { tokens, error: null })).catch(e => {
        if (e instanceof HttpError && [400, 401].includes(e.status)) { this.touch(b, { error: 'signin' }); throw new UserError('Your sign-in has run out. Sign in again from your profile'); }
        throw e;
      }).finally(() => { b.renewing = null; });
      return b.renewing;
    };
    return async (url, opt = {}) => {
      // Only reading waits its turn. Sending and archiving go straight out.
      const read = !opt.method || opt.method === 'GET', go = () => call(url, { ...opt, ...(read && b.acct.type === 'google' ? { pace: b.pace ??= new Pace() } : {}), headers: { ...opt.headers, authorization: 'Bearer ' + b.acct.tokens.access } });
      if (b.acct.tokens.exp < Date.now() + 60000) await renew();
      try { return await go(); } catch (e) { if (!(e instanceof HttpError && e.status === 401)) throw e; await renew(); return go(); }
    };
  }
  touch(b, o) { b.acct = this.accounts.set(b.acct.id, { ...b.acct, ...o }); }

  // ---- the free AI
  setup(id) {
    if (!this.local.find(id)) throw new UserError('That model is not on the list'); if (this.local.job) throw new UserError('Another download is still running');
    this.save({ localWant: id, asked: true });
    this.local.install(id).then(() => { this.pick(id); this.notify({ aiReady: this.local.find(id).name }); }).catch(() => {});
  }
  pick(id) { if (!this.local.installed(id)) return this.setup(id); this.local.use(id); this.aiError = null; for (const b of this.boxes.values()) b.stuck.clear(); this.save({ localModel: id, localWant: null, brain: 'local', asked: true }); this.run(); }
  stopSetup() { this.save({ localWant: null }); this.local.cancel(); }
  dropModel(id) { this.local.remove(id); if (this.settings.localModel === id) { this.local.model = null; this.save({ localModel: null }); } }

  // ---- background work
  async run(id = this.settings.active) {
    const b = this.boxes.get(id); if (!b || b.acct.type === 'sample') return;
    if (b.running) { b.again = true; return b.running; }
    b.running = (async () => { do { b.again = false; await (b.acct.cursor ? this.sync(b) : this.first(b)); await this.think(b); } while (b.again && this.boxes.has(id)); })()
      .catch(e => { console.error('background', e.message); }).finally(() => { b.running = null; b.status = { ...b.status, phase: 'idle' }; this.notify(); });
    return b.running;
  }
  // The first download takes minutes, so the newest emails are sorted while older ones still arrive. Replies wait until everything is here.
  async first(b) {
    let going = true; const s = this.sync(b).finally(() => { going = false; }); s.catch(() => {});
    while (going) { const n = b.msgs.size; if (n) await this.think(b, false); if (going && b.msgs.size === n) await Promise.race([s.catch(() => {}), new Promise(k => setTimeout(k, 1000))]); }
    await s;
  }
  async sync(b) {
    let last = 0; b.status = { phase: 'sync', at: b.status.at }; this.notify(); const tell = o => { b.status = { ...b.status, ...o }; if (Date.now() - last > 700 || o.wait) { last = Date.now(); this.notify(); } };
    if (b.acct.type === 'google') (b.pace ??= new Pace()).onWait = () => tell({ wait: true });
    try {
      const r = await PROVIDERS[b.acct.type].sync(this.api(b), b.acct.cursor, { onProgress: (got, of) => tell({ got, of, wait: false }), have: id => b.msgs.has(id), start: b.acct.start, onStart: start => this.touch(b, { start }),
        onBatch: l => { if (!this.boxes.has(b.acct.id)) throw new UserError('Disconnected'); this.vault.tx(() => { for (const m of l) b.msgs.set(m.id, m); }); b.dirty = true; this.notify(); } });
      if (!this.boxes.has(b.acct.id)) return;
      this.vault.tx(() => {
        for (const m of r.messages) b.msgs.set(m.id, m);
        for (const { id, f } of r.flags) { const m = b.msgs.get(id); if (m) b.msgs.set(id, { ...m, f }); }
        for (const id of r.removed) for (const k of ['msgs', 'ai', 'sent', 'drafts']) if (b[k].has(id)) b[k].delete(id);
      });
      b.dirty = true; this.touch(b, { cursor: r.cursor, start: null }); b.status = { phase: 'sync', at: Date.now() };
    } catch (e) { b.status = { phase: 'idle', at: b.status.at, error: e instanceof UserError ? e.message : 'Could not check for new mail. Trying again soon' }; throw e; } finally { this.notify(); }
  }
  slim(b, m, n = 6000) { return { id: m.id, sent_at: when(m.ts), from: `${m.from.name} <${m.from.email}>`, to: m.to.map(a => a.email).slice(0, 8), ...(m.replyTo.length && m.replyTo[0].email !== m.from.email ? { replies_go_to: m.replyTo[0].email } : {}), subject: m.subject, bulk_mail: m.list, attachments: m.att.map(a => a.name), text: clip(ownText(m.text), n) }; }
  ctx(b) { return { now: when(Date.now()), person: `${this.settings.name || b.acct.name} <${b.acct.email}>` }; }
  async think(b, write = true) {
    if (!this.ai.ready) return;
    b.status = { ...b.status, phase: 'think' };
    const guard = async fn => { try { await fn(); this.aiError = null; return true; } catch (e) { const x = this.ai.explain(e); if (x.code === 'refusal' || x.code === 'output') return true; this.aiError = { code: x.code, message: x.message }; this.notify(); return false; } };
    // The free AI takes one email at a time, real people first, and leaves older bulk mail roughly sorted to save the battery.
    const T = [...b.threads().values()], fresh = Date.now() - 14 * DAY, free = this.ai.free, lanes = free ? 1 : 2;
    // An email the AI could not handle twice is left alone instead of being tried forever.
    const bad = id => (b.stuck.get(id) || 0) >= 2, tried = l => { for (const id of l) if (!b.ai.has(id) && !b.sent.has(id)) b.stuck.set(id, (b.stuck.get(id) || 0) + 1); };
    const inn = T.filter(t => t.lastIn && t.last === t.lastIn && t.lastIn.f.inbox && t.lastIn.ts > fresh && !b.ai.has(t.lastIn.id) && !bad(t.lastIn.id) && !(free && t.lastIn.list && t.lastIn.ts < Date.now() - 4 * DAY)).sort((x, y) => (free ? x.lastIn.list - y.lastIn.list : 0) || y.last.ts - x.last.ts);
    const out = T.filter(t => b.mine_(t.last) && t.last.ts > Date.now() - 21 * DAY && !b.sent.has(t.last.id) && !bad(t.last.id) && t.last.to.some(a => a.email !== b.acct.email) && !t.last.to.every(a => BOT.test(a.email)));
    let done = 0, ok = true; const total = inn.length + out.length;
    const step = n => { done += n; b.status = { ...b.status, phase: 'think', done, total }; this.notify(); };
    const chunk = (l, n) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
    if (total) step(0);
    await pool(chunk(inn, free ? 1 : 6), lanes, async g => {
      if (!ok) return;
      ok = await guard(async () => {
        const corrections = b.learn.values().slice(-40).map(l => ({ sender: `${l.name} <${l.from}>`, subject: l.subject, correction: { cat: `belongs in ${l.to}`, notme: 'does not need me', needs: 'needs me', less: 'is less urgent than you thought' }[l.kind] }));
        const r = await this.ai.triage({ ...this.ctx(b), corrections }, g.map(t => ({ ...this.slim(b, t.lastIn), earlier_in_conversation: t.all.slice(-4, -1).map(m => ({ from: b.mine_(m) ? 'the person' : m.from.name, sent_at: when(m.ts), text: clip(ownText(m.text), 1200) })), person_has_written_to_sender: T.some(x => x.all.some(m => b.mine_(m) && m.to.some(a => a.email === t.lastIn.from.email))) })));
        for (const [id, v] of r) { const m = b.msgs.get(id); if (m) b.ai.set(id, { ...v, id: undefined, cat: b.learned(m) || v.cat, by: free ? 'local' : 'claude' }); }
      });
      if (ok) tried(g.map(t => t.lastIn.id));
      step(g.length);
    });
    await pool(chunk(out, free ? 1 : 8), 1, async g => {
      if (!ok) return;
      ok = await guard(async () => { const r = await this.ai.sent(this.ctx(b), g.map(t => this.slim(b, t.last, 3000))); for (const [id, v] of r) if (b.msgs.has(id)) b.sent.set(id, { ...v, id: undefined }); });
      if (ok) tried(g.map(t => t.last.id));
      step(g.length);
    });
    if (!write) return;
    if (ok) ok = await guard(() => this.learnStyle(b));
    if (!ok) return;
    const todo = [...b.threads().values()].filter(t => b.verdict(t) === 'needs' && b.ai.get(t.lastIn.id)?.kind === 'reply' && !b.drafts.has(t.lastIn.id) && !bad('d' + t.lastIn.id)).map(t => [t, 'base']).slice(0, 20);
    todo.push(...this.waiting(b).filter(w => w.nudge && w.nudge <= ymd() && !b.drafts.has(w.t.last.id)).map(w => [w.t, 'base']).slice(0, 10));
    await pool(todo, lanes, async ([t, tone]) => { if (ok) { ok = await guard(() => this.write(b, t, tone)); if (ok && !b.drafts.has(t.last.id)) b.stuck.set('d' + t.last.id, (b.stuck.get('d' + t.last.id) || 0) + 1); this.notify(); } });
  }
  async learnStyle(b, force) {
    const mine = [...b.msgs.values()].filter(m => b.mine_(m) && !m.f.trash && ownText(m.text).length > 15).sort((x, y) => y.ts - x.ts), s = b.acct.style;
    if (mine.length < 3) { if (force) throw new UserError('There are not enough sent emails to learn from yet'); return; }
    if (!force && s && mine.length - s.count < 40) return;
    const r = await this.ai.style(mine.slice(0, 40).map(m => ({ to: m.to.map(a => a.name).join(', '), subject: m.subject, text: clip(ownText(m.text), 1500) })));
    this.touch(b, { style: { ...r, notes: s?.notes || '', count: mine.length, at: Date.now() } });
  }
  // Looks through the rest of the mailbox for emails that may hold the answer.
  related(b, t) {
    const words = s => new Set((s.toLowerCase().match(/[\p{L}\d]{4,}/gu) || []));
    const q = words(t.last.subject + ' ' + ownText(t.last.text)), df = new Map(), docs = [];
    for (const m of b.msgs.values()) if (m.tid !== t.tid && !m.f.trash && !m.f.spam && !m.list) { const w = words(m.subject + ' ' + ownText(m.text)); docs.push([m, w]); for (const x of w) if (q.has(x)) df.set(x, (df.get(x) || 0) + 1); }
    return docs.map(([m, w]) => [m, [...w].reduce((n, x) => n + (df.has(x) ? Math.log(1 + docs.length / df.get(x)) : 0), 0) / Math.sqrt(w.size + 20)]).filter(x => x[1] > .4).sort((x, y) => y[1] - x[1]).slice(0, 6).map(([m]) => this.slim(b, m, 1500));
  }
  async write(b, t, tone, first) {
    const m = t.last, key = m.id, follow = b.mine_(m);
    if (b.acct.type === 'sample') { const d = b.tones[key]?.[tone]; if (!d) throw new UserError('Sample emails only have ready-made replies'); return b.drafts.set(key, { ...d, tone, picks: b.drafts.get(key)?.picks || {}, text: null }); }
    b.writing.add(key); this.notify();
    try {
      const who = (follow ? m.to[0] : m.from)?.email, sent = [...b.msgs.values()].filter(x => b.mine_(x) && x.tid !== t.tid && !x.f.trash).sort((x, y) => y.ts - x.ts), prev = b.drafts.get(key);
      const d = await this.ai.draft({ ...this.ctx(b), task: follow ? 'follow-up' : 'reply', recipient: who, style_guide: b.acct.style?.guide || 'Not known yet. Keep it short, plain and friendly.', style_notes_from_the_person: b.acct.style?.notes || '',
        already_sent_to_recipient: sent.filter(x => x.to.some(a => a.email === who)).slice(0, 4).map(x => clip(ownText(x.text), 1500)), sent_to_others: sent.filter(x => !x.to.some(a => a.email === who)).slice(0, 3).map(x => clip(ownText(x.text), 1000)),
        conversation: t.all.slice(-10).map(x => ({ ...this.slim(b, x, 8000), written_by_the_person: b.mine_(x) })), related_emails: this.related(b, t), previous_draft: tone === 'base' ? null : prev?.text || prev?.body || null }, tone, first);
      return b.drafts.set(key, { ...d, tone, picks: {}, text: null });
    } finally { b.writing.delete(key); }
  }

  // ---- views
  row(b, t) { const m = t.lastIn || t.last, a = b.ai.get(m.id), s = b.st(t.tid); return { tid: t.tid, who: t.lastIn ? m.from.name : 'To ' + (m.to[0]?.name || 'nobody'), org: isOrg(m), subj: m.subject, line: t.last.snippet, ts: t.last.ts, cat: b.cat(t), unread: t.all.some(x => x.f.unread), att: t.all.some(x => x.att.length), note: a?.remind && a.remind > ymd() && s.handled !== m.id ? a.remind : null, n: t.all.length }; }
  item(b, t) { const m = t.lastIn, a = b.ai.get(m.id) || {}, d = b.drafts.get(m.id); return { ...this.row(b, t), lvl: b.level(t), kind: a.kind || 'reply', ask: a.ask || m.subject, sum: a.summary || '', why: a.why || 'You said this needs you', due: a.due, facts: a.facts || [], to: this.recipient(m).email, toName: this.recipient(m).name, others: this.others(b, m).length, draft: d || null, writing: b.writing.has(m.id) }; }
  recipient(m) { return m.replyTo[0] || m.from; }
  others(b, m) { const r = this.recipient(m).email; return [...m.to, ...m.cc].filter((a, i, l) => a.email !== b.acct.email && a.email !== r && l.findIndex(x => x.email === a.email) === i); }
  waiting(b) { return [...b.threads().values()].filter(t => b.mine_(t.last) && b.sent.get(t.last.id)?.waiting && b.st(t.tid).handled !== t.last.id && t.last.ts > Date.now() - 45 * DAY).map(t => ({ t, ...b.sent.get(t.last.id) })); }
  state() {
    const s = this.settings, b = this.box(), pub = a => ({ id: a.id, type: a.type, email: a.email, name: a.name, picture: a.picture, error: a.error || null });
    const base = { settings: { ...s, apiKey: undefined }, ai: { source: this.ai.source, local: this.local.view(), error: this.aiError, spent: this.use.get(ymd())?.usd || 0, month: this.use.entries().filter(([d]) => d.slice(0, 7) === ymd().slice(0, 7)).reduce((n, [, v]) => n + v.usd, 0), models: Object.entries(MODELS).map(([id, m]) => ({ id, name: m.name, note: m.note })) }, accounts: this.accounts.values().map(pub), port: this.port, cats: CATS };
    if (!b) return base;
    const T = [...b.threads().values()].sort((x, y) => y.last.ts - x.last.ts), needs = [], unsure = [], mail = [], arch = [], sent = [];
    for (const t of T) {
      const v = b.verdict(t); if (v === 'needs') needs.push(this.item(b, t)); else if (v === 'unsure') unsure.push(this.item(b, t));
      const r = this.row(b, t);
      if (t.lastIn) (t.all.some(m => m.f.inbox && !b.mine_(m)) ? mail : arch).push({ ...r, needs: v === 'needs' });
      for (const m of t.all) if (b.mine_(m)) sent.push({ tid: t.tid, who: m.to[0]?.name || m.to[0]?.email || 'No recipient', org: false, subj: m.subject, line: ownText(m.text).replace(/\s+/g, ' ').slice(0, 140), ts: m.ts });
    }
    const order = { urgent: 0, important: 1, low: 2 }; needs.sort((x, y) => order[x.lvl] - order[y.lvl] || (parseDue(x.due) ?? Infinity) - (parseDue(y.due) ?? Infinity) || y.ts - x.ts);
    const follow = this.waiting(b).map(({ t, what, nudge, nudge_why }) => ({ tid: t.tid, who: t.last.to[0]?.name, to: t.last.to[0]?.email, toName: t.last.to[0]?.name, org: false, ask: what, ts: t.last.ts, nudge, when: nudge_why, draft: b.drafts.get(t.last.id) || null, writing: b.writing.has(t.last.id) })).sort((x, y) => (x.nudge || '9').localeCompare(y.nudge || '9'));
    const promises = [...b.msgs.values()].filter(m => b.sent.get(m.id)?.promise && !m.f.trash && b.st('promise:' + m.id).done !== true).map(m => ({ pid: m.id, tid: m.tid, who: m.to[0]?.name, ts: m.ts, ...b.sent.get(m.id).promise })).filter(p => (parseDue(p.due) || 0) > Date.now() - 7 * DAY).sort((x, y) => x.due.localeCompare(y.due));
    return { ...base, account: pub(b.acct), style: b.acct.style ? { summary: b.acct.style.summary, notes: b.acct.style.notes, at: b.acct.style.at } : b.acct.type === 'sample' ? { summary: ['You write short emails and get to the point', 'You sign off with Thanks and your first name', 'You are more formal with your landlord than with friends'], notes: '', at: null } : null, status: b.status, inbox: needs, unsure, mail: mail.slice(0, 600), archive: arch.slice(0, 300), sent: sent.sort((x, y) => y.ts - x.ts).slice(0, 300), follow, promises, mine: b.mine.values().sort((x, y) => y.ts - x.ts), learned: b.learn.values(), total: b.msgs.size };
  }
  open(tid) {
    const b = this.need(), t = this.thread(b, tid);
    const unread = t.all.filter(m => m.f.unread);
    if (unread.length && b.acct.type !== 'sample') { for (const m of unread) b.msgs.set(m.id, { ...m, f: { ...m.f, unread: false } }); b.dirty = true; PROVIDERS[b.acct.type].markRead(this.api(b), unread.map(m => m.id)).catch(e => console.error('mark read', e.message)); this.notify(); }
    const v = t.lastIn ? this.item(b, t) : null;
    return { tid, subj: t.all[0].subject, item: v, verdict: b.verdict(t), mineLast: b.mine_(t.last), msgs: t.all.map((m, i) => ({ id: m.id, mine: b.mine_(m), who: m.from.name, email: m.from.email, org: isOrg(m), to: m.to, cc: m.cc, ts: m.ts, text: ownText(m.text), html: !!m.html, att: m.att.map((a, j) => ({ i: j, name: a.name, size: a.size })), last: i === t.all.length - 1 })) };
  }
  html(id) { const m = this.need().msgs.get(id); if (!m?.html) throw new UserError('This email has no original layout'); return m.html; }
  async file(id, i) { const b = this.need(), m = b.msgs.get(id), a = m?.att[i]; if (!a) throw new UserError('That attachment is gone'); return { name: a.name, data: await PROVIDERS[b.acct.type].attachment(this.api(b), id, a.id) }; }

  // ---- actions
  learnFrom(b, t, kind, to) { const m = t.lastIn || t.last, id = randomUUID(); b.learn.set(id, { id, kind, to: to || null, from: m.from.email, name: m.from.name, subject: m.subject, at: Date.now() }); return () => b.learn.delete(id); }
  async act({ type, tid, value }) {
    const b = this.need(), undo = []; const back = () => this.undoable(async () => { for (const f of undo.reverse()) await f(); });
    if (type === 'forget') { const l = b.learn.get(tid); b.learn.delete(tid); if (l) undo.push(() => b.learn.set(tid, l)); this.notify(); return back(); }
    if (type === 'kept') { undo.push(b.patch('promise:' + tid, { done: true })); this.notify(); return back(); }
    const t = this.thread(b, tid), m = t.lastIn || t.last;
    if (type === 'done') undo.push(b.patch(tid, { handled: t.last.id }));
    else if (type === 'notme') undo.push(b.patch(tid, { needs: { id: m.id, v: false } }), this.learnFrom(b, t, 'notme'));
    else if (type === 'needs') undo.push(b.patch(tid, { needs: { id: m.id, v: true } }), this.learnFrom(b, t, 'needs'));
    else if (type === 'less') undo.push(b.patch(tid, { level: { id: m.id, v: b.level(t) === 'urgent' ? 'important' : 'low' } }), this.learnFrom(b, t, 'less'));
    else if (type === 'move') { if (!CATS.includes(value)) throw new UserError('Unknown category'); undo.push(b.patch(tid, { cat: value }), this.learnFrom(b, t, 'cat', value)); }
    else if (type === 'archive' || type === 'trash') {
      const l = t.all.filter(x => type === 'trash' ? true : x.f.inbox), ids = l.map(x => x.id);
      if (ids.length && b.acct.type !== 'sample') await PROVIDERS[b.acct.type][type](this.api(b), ids);
      for (const x of l) b.msgs.set(x.id, { ...x, f: { ...x.f, ...(type === 'trash' ? { trash: true } : { inbox: false }) } });
      undo.push(async () => { if (ids.length && b.acct.type !== 'sample') await PROVIDERS[b.acct.type][type](this.api(b), ids, true); for (const x of l) if (b.msgs.has(x.id)) b.msgs.set(x.id, x); b.dirty = true; });
    } else throw new UserError('Unknown action');
    b.dirty = true; this.notify(); return back();
  }
  async draft({ tid, tone = 'base' }) {
    const b = this.need(), t = this.thread(b, tid);
    try { await this.write(b, t, tone, true); this.aiError = null; } catch (e) { if (e instanceof UserError) throw e; throw this.ai.explain(e); } finally { this.notify(); }
  }
  saveDraft({ tid, text, picks }) { const b = this.need(), t = this.thread(b, tid), d = b.drafts.get(t.last.id) || { questions: [], body: '', voice: '', tone: 'base' }; b.drafts.set(t.last.id, { ...d, text: text ?? null, picks: picks || {} }); this.notify(); }
  send({ tid, draftId, to, cc, subject, text, all }) {
    const b = this.need(); text = String(text || '').trim();
    if (b.acct.type === 'sample') { if (tid) { const t = this.thread(b, tid), u = b.patch(tid, { handled: t.last.id }); this.notify(); return { ...this.undoable(u), sample: true }; } throw new UserError('Sample emails can’t be sent. Connect your own email first'); }
    if (!text) throw new UserError('The email is empty');
    if (/\{\{\d+\}\}|\[\[\d+\|/.test(text)) throw new UserError('Pick an answer first');
    let msg, u = () => {};
    if (tid) {
      const t = this.thread(b, tid), m = t.last, mine = b.mine_(m), target = mine ? m : t.lastIn;
      // The address always comes from the email itself, never from Claude.
      const rcpt = mine ? m.to : [this.recipient(target)], more = all && !mine ? this.others(b, target) : mine ? m.cc : [];
      if (!rcpt.length || !rcpt.every(a => validEmail(a.email))) throw new UserError('This email has no address to reply to');
      msg = { tid, replyId: m.id, to: rcpt, cc: more, subject: reSubject(t.all[0].subject), inReplyTo: m.msgId, references: m.refs };
      u = b.patch(tid, { handled: m.id });
    } else {
      const split = s => String(s || '').split(/[,;\s]+/).filter(Boolean).map(e => ({ email: e, name: '' })), T = split(to), C = split(cc);
      const bad = [...T, ...C].find(a => !validEmail(a.email)); if (bad) throw new UserError(`${bad.email} is not a complete email address`);
      if (!T.length) throw new UserError('Add who it is for');
      msg = { to: T, cc: C, subject: String(subject || '').trim() || '(no subject)' };
    }
    const id = randomUUID(), full = { ...msg, id, acct: b.acct.id, from: { name: this.settings.name || b.acct.name, email: b.acct.email }, text };
    const old = draftId && b.mine.get(draftId); if (old) b.mine.delete(draftId);
    this.queue.set(id, full);
    const timer = setTimeout(() => this.deliver(id), Number(process.env.CATMAIL_SEND_DELAY) || 8000); this.outbox.set(id, timer);
    this.notify();
    return this.undoable(() => { if (!this.queue.has(id) || !this.outbox.has(id)) throw new UserError('It has already been sent'); clearTimeout(timer); this.outbox.delete(id); this.queue.delete(id); u(); if (old) b.mine.set(draftId, old); });
  }
  async deliver(id) {
    const o = this.queue.get(id), b = this.boxes.get(o?.acct); this.outbox.delete(id); if (!o || !b) return;
    try { await PROVIDERS[b.acct.type].send(this.api(b), o); this.queue.delete(id); this.run(b.acct.id); this.notify({ sent: o.to[0].name || o.to[0].email }); }
    catch (e) {
      console.error('send', e.message); this.queue.delete(id);
      b.mine.set(id, { id, to: o.to.map(a => a.email).join(', '), cc: (o.cc || []).map(a => a.email).join(', '), subject: o.subject, text: o.text, tid: o.tid || null, ts: Date.now(), unsent: true });
      // Leave the conversation in Inbox, because it still needs an answer.
      if (o.tid && b.st(o.tid).handled === o.replyId) b.patch(o.tid, { handled: null });
      // A timeout can hide a send that worked, so say so instead of inviting a double send.
      this.notify({ failed: e instanceof HttpError || e instanceof UserError ? `Not sent. ${e instanceof UserError ? e.message : 'Your email provider refused it'}. It is saved in Drafts` : 'The connection dropped while sending. Check Sent before trying again. A copy is in Drafts' });
    }
  }
  saveMine({ id, to, cc, subject, text }) { const b = this.need(); id ||= randomUUID(); b.mine.set(id, { ...b.mine.get(id), id, to: String(to || ''), cc: String(cc || ''), subject: String(subject || ''), text: String(text || ''), ts: Date.now() }); this.notify(); return { id }; }
  dropMine({ id }) { const b = this.need(), old = b.mine.get(id); b.mine.delete(id); this.notify(); return this.undoable(() => old && b.mine.set(id, old)); }

  // ---- search
  match(b, f) {
    const has = (m, w) => (m.subject + ' ' + m.from.name + ' ' + m.from.email + ' ' + m.to.map(a => a.name + ' ' + a.email).join(' ') + ' ' + m.text).toLowerCase().includes(w.toLowerCase());
    return [...b.threads().values()].filter(t => {
      if (f.unanswered && !(b.verdict(t) && b.ai.get(t.lastIn.id)?.kind === 'reply')) return false;
      if (f.unread && !t.all.some(m => m.f.unread)) return false;
      if (f.files && !t.all.some(m => m.att.length)) return false;
      if (f.cat && b.cat(t) !== f.cat) return false;
      return t.all.some(m => (!f.sent || b.mine_(m)) && (!f.from?.length || f.from.includes(m.from.email)) && (!f.after || ymd(new Date(m.ts)) >= f.after) && (!f.before || ymd(new Date(m.ts)) <= f.before) && (f.words || []).every(g => !g.length || g.some(w => has(m, w))));
    }).sort((x, y) => y.last.ts - x.last.ts).slice(0, 50).map(t => this.row(b, t));
  }
  async search({ q, smart }) {
    const b = this.need(); q = String(q || '').trim().slice(0, 300); if (!q) return { rows: [] };
    if (!smart || !this.ai.ready || b.acct.type === 'sample') {
      const canned = b.acct.type === 'sample' && this.cannedSearch(b, q); if (canned) return canned;
      return { says: null, rows: this.match(b, { words: q.toLowerCase().split(/\s+/).filter(w => w.length > 1).map(w => [w]) }) };
    }
    const people = new Map(); for (const m of b.msgs.values()) for (const a of b.mine_(m) ? m.to : m.list ? [] : [m.from]) { const p = people.get(a.email) || { name: a.name, email: a.email, n: 0, about: new Set() }; p.n++; if (p.about.size < 3) p.about.add(m.subject); people.set(a.email, p); }
    try {
      const f = await this.ai.search({ ...this.ctx(b), people: [...people.values()].sort((x, y) => y.n - x.n).slice(0, 150).map(p => ({ name: p.name, email: p.email, about: [...p.about] })) }, q);
      return { says: f.says, rows: this.match(b, f) };
    } catch (e) { throw this.ai.explain(e); }
  }
  cannedSearch(b, q) {
    const l = q.toLowerCase(), f = /landlord/.test(l) ? ['from Marcus Bell, your landlord', { from: ['marcus.bell@example.com'] }] : /unpaid|bill|owe/.test(l) ? ['bills and invoices with no payment yet', { words: [['unpaid', 'expired']] }] : /repl/.test(l) ? ['emails that asked you something and have no reply', { unanswered: true }] : /application/.test(l) ? ['your university application', { words: [['application']] }] : null;
    return f && { says: f[0], rows: this.match(b, f[1]) };
  }
}
export { AiError };
