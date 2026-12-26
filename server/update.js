// Keeps CatMail up to date from its releases on GitHub. It only looks and tells you; nothing changes until you press Update.
import { spawn, execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, cpSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync, writeSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'ShriyansJ/catmail', FILE = 'CatMail-for-Windows.zip', DAY = 864e5, MAX = 400e6;
const where = () => { const T = process.env.CATMAIL_TEST_URL; return T ? { test: true, api: T + '/u/releases', from: T + '/u/' } : { api: `https://api.github.com/repos/${REPO}/releases`, from: `https://github.com/${REPO}/releases/download/` }; };
const nap = ms => new Promise(k => setTimeout(k, ms)), clear = p => rmSync(p, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
export const newer = (a, b) => { const [x, y] = [a, b].map(v => String(v).split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false; };
// CHANGELOG.md and the text of a release look the same: a line about the version, then a list.
export const points = text => String(text || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && !/^(#|<!--)/.test(l)).map(l => l.replace(/^[-*]\s+/, '').replace(/\*\*|`/g, '').slice(0, 400)).slice(0, 30);
export function changelog(text) { return String(text).replace(/\r/g, '').split(/^## /m).slice(1).map(p => { const [head, ...rest] = p.split('\n'), m = /^(\d+\.\d+\.\d+)(?:,\s*(\d{4}-\d\d-\d\d))?/.exec(head); return m && { version: m[1], date: m[2] || null, points: points(rest.join('\n')) }; }).filter(Boolean); }

export class Updater {
  constructor({ root, data, settings, notify = () => {}, progress = () => {}, busy = () => false, quit = () => {} }) {
    this.root = root; this.dir = join(data, 'update'); this.settings = settings; this.notify = notify; this.progress = () => progress(this.view().job); this.busy = busy; this.quit = quit; this.job = null; this.error = null; this.found = null; this.version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    try { this.own = changelog(readFileSync(join(root, 'CHANGELOG.md'), 'utf8')); } catch { this.own = []; }
    // What the last update left behind: whether it worked, and files that are no longer needed.
    try { const r = JSON.parse(readFileSync(join(this.dir, 'result.json'), 'utf8')); if (r.error) this.error = r.error; else if (r.version === this.version) this.done = r.version; } catch {}
    if (existsSync(this.dir)) setTimeout(() => { if (!this.job) try { clear(this.dir); } catch {} }, where().test ? 0 : 20000).unref();
  }
  // Someone working on the code has their own copy, which an update must never write over.
  get source() { return existsSync(join(this.root, '.git')); }
  get latest() { return this.found?.list.find(r => r.file) || null; }
  view() {
    const l = this.latest, up = !!l && newer(l.version, this.version), list = this.found?.list || this.own;
    return { version: this.version, available: up ? l.version : null, size: up ? l.file.size : 0, checked: this.found?.at || null, checking: !!this.checking, auto: this.settings().autoUpdate !== false, source: this.source, job: this.job && { phase: this.job.phase, done: this.job.done, total: this.job.total }, error: this.error, updated: this.done || null,
      news: list.map(({ version, date, points }) => ({ version, date, points, isNew: newer(version, this.version), here: version === this.version })) };
  }
  // Runs now and then while CatMail is open. GitHub sees a request for this list and nothing about you or your mail.
  async maybe() { if (this.settings().autoUpdate !== false && !(this.found && Date.now() - this.found.at < DAY) && !(Date.now() - this.tried < 36e5)) await this.check(true).catch(() => {}); }
  check(quiet) {
    this.tried = Date.now(); if (!quiet) this.error = null;
    return this.checking ??= (async () => {
      try {
        const r = await fetch(where().api + '?per_page=20', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'CatMail' }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error('GitHub answered ' + r.status);
        const list = (await r.json()).filter(x => !x.draft && !x.prerelease && /^v\d+\.\d+\.\d+$/.test(x.tag_name)).map(x => {
          const a = (x.assets || []).find(f => f.name === FILE && f.state !== 'starter'), sha = /^sha256:([0-9a-f]{64})$/.exec(a?.digest || '')?.[1];
          return { version: x.tag_name.slice(1), date: (x.published_at || '').slice(0, 10) || null, points: points(x.body), file: a && sha && a.size < MAX && a.browser_download_url.startsWith(where().from) ? { url: a.browser_download_url, size: a.size, sha } : null };
        }).sort((a, b) => newer(a.version, b.version) ? -1 : 1);
        this.found = { at: Date.now(), list };
      } catch (e) { console.error('update check', e.message); throw e; } finally { this.checking = null; this.notify(); }
    })();
  }
  refuse() { const l = this.latest; return this.source ? 'This is the project folder, so it is not updated from here' : !l || !newer(l.version, this.version) ? 'You already have the newest version' : null; }
  async install() {
    if (this.job || this.refuse()) return; const l = this.latest;
    const job = this.job = { phase: 'download', done: 0, total: l.file.size }; this.error = null; this.notify();
    try {
      try { const t = join(this.root, '.write-test'); writeFileSync(t, ''); rmSync(t); } catch { throw Object.assign(new Error('CatMail can’t change its own folder. Move the CatMail folder somewhere like Documents and try again'), { say: true }); }
      clear(this.dir); mkdirSync(this.dir, { recursive: true }); const zip = join(this.dir, 'new.zip'), h = createHash('sha256'), fd = openSync(zip, 'w'); let said = 0;
      try {
        const r = await fetch(l.file.url, { headers: { 'user-agent': 'CatMail' }, signal: AbortSignal.timeout(30 * 60000) }); if (!r.ok) throw new Error('download ' + r.status);
        for await (const c of r.body) { job.done += c.length; if (job.done > l.file.size) throw new Error('too long'); h.update(c); writeSync(fd, c); if (Date.now() - said > 400) { said = Date.now(); this.progress(); } }
      } finally { closeSync(fd); }
      if (job.done !== l.file.size || h.digest('hex') !== l.file.sha) throw Object.assign(new Error('The download was damaged, so it was thrown away. Try again'), { say: true });
      job.phase = 'unpack'; this.progress(); const out = join(this.dir, 'files'); mkdirSync(out);
      await new Promise((k, no) => execFile(join(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'), ['-xf', zip, '-C', out], { windowsHide: true }, e => e ? no(e) : k()));
      const fresh = join(out, 'CatMail'); if (JSON.parse(readFileSync(join(fresh, 'package.json'), 'utf8')).version !== l.version || !existsSync(join(fresh, 'server/update.js')) || !existsSync(join(fresh, 'server/launch.js'))) throw new Error('unexpected contents');
      // An email waiting out its undo time goes first.
      job.phase = 'restart'; this.progress(); for (let i = 0; i < 240 && this.busy(); i++) await nap(250);
      const node = join(fresh, 'runtime/node.exe');
      spawn(existsSync(node) ? node : process.execPath, [join(fresh, 'server/update.js'), '--swap', this.root, String(process.pid)], { detached: true, windowsHide: true, stdio: 'ignore', cwd: this.dir, env: process.env }).unref(); await nap(300); this.quit();
    } catch (e) { console.error('update', e.message); this.job = null; try { clear(this.dir); } catch {} this.error = e.say ? e.message : 'The update stopped. Nothing was changed, so you can try again'; this.notify(); }
  }
}

// Runs from the unpacked new version once the old one has closed: moves the old files aside, puts the new ones in, and puts the old ones back if anything goes wrong.
const patient = async f => { for (let i = 0; ; i++) try { return f(); } catch (e) { if (i > 40) throw e; await nap(250); } };
export async function swap(root, pid, fresh = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  for (let i = 0; i < 240; i++) { try { process.kill(pid, 0); } catch { break; } await nap(250); }
  const old = join(root, '.old-version'), next = join(root, '.new-version'), moved = [], put = [], names = readdirSync(fresh); let result;
  try {
    // Everything is copied next to the old files first, so the change itself is only a few renames.
    clear(old); clear(next); mkdirSync(old); cpSync(fresh, next, { recursive: true });
    for (const n of names) if (existsSync(join(root, n))) { await patient(() => renameSync(join(root, n), join(old, n))); moved.push(n); }
    for (const n of names) { await patient(() => renameSync(join(next, n), join(root, n))); put.push(n); }
    result = { version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version };
  } catch (e) {
    for (const n of put) try { clear(join(root, n)); } catch {}
    for (const n of moved) await patient(() => renameSync(join(old, n), join(root, n))).catch(() => {});
    result = { error: 'The update could not be finished, so your old version was put back', why: e.message };
  }
  for (const d of [old, next]) try { clear(d); } catch {}
  writeFileSync(join(resolve(fresh, '../..'), 'result.json'), JSON.stringify(result)); return result;
}
if (process.argv[2] === '--swap' && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = process.argv[3]; await swap(root, Number(process.argv[4])); const node = join(root, 'runtime/node.exe');
  // The window is still open and finds the new version by itself.
  spawn(existsSync(node) ? node : process.execPath, [join(root, 'server/launch.js')], { detached: true, windowsHide: true, stdio: 'ignore', cwd: root, env: { ...process.env, CATMAIL_NO_WINDOW: '1' } }).unref();
}
