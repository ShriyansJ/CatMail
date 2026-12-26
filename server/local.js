// The free AI. A model from the list below runs on this computer through llama.cpp, so no email text leaves it and nothing costs money.
import http from 'node:http';
import os from 'node:os';
import { spawn, execFile, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, renameSync, rmSync, readFileSync, writeFileSync, statfsSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { open } from 'node:fs/promises';

const HF = (repo, rev, file) => `https://huggingface.co/${repo}/resolve/${rev}/${file}`, GB = 1e9;
// Every download is pinned to one exact file and checked against its published fingerprint before it is used.
// active is how much of the model is read for each word, which is what decides the speed without a graphics card.
export const CATALOG = [
  { id: 'gemma-4-26b', name: 'Gemma 4 26B', by: 'Google', note: 'Best quality', size: 14439363584, active: 3, rank: 5, sha: '3eca3b8f6d7baf218a7dd6bba5fb59a56ee25fe2d567b6f5f589b4f697eca51d', url: HF('google/gemma-4-26B-A4B-it-qat-q4_0-gguf', 'd1c082be9cf3c8a514acf63b8761f4b41935842e', 'gemma-4-26B_q4_0-it.gguf') },
  { id: 'gemma-4-12b', name: 'Gemma 4 12B', by: 'Google', note: 'Better drafts, wants a graphics card', size: 6975879296, active: 7, rank: 4, sha: '93567e57a8fe10b23569b9d9ec38cd005deedf71e29477c421a4b83f418a538b', url: HF('google/gemma-4-12B-it-qat-q4_0-gguf', '29d097773436b69ff9feafd636ab4cf873786537', 'gemma-4-12b-it-qat-q4_0.gguf') },
  { id: 'gemma-4-e4b', name: 'Gemma 4 E4B', by: 'Google', note: 'Good all round', size: 5154941280, active: 2.6, rank: 3, sha: '676c35070db6dbe52f93e9c864ee0fba4eddea94b9c875d9cb10daff453fbaee', url: HF('google/gemma-4-E4B-it-qat-q4_0-gguf', '4b4a2c1d584be7264f87aac328a1bc739ce81b6c', 'gemma-4-E4B_q4_0-it.gguf') },
  { id: 'qwen3.5-2b', name: 'Qwen3.5 2B', by: 'Alibaba', note: 'Small and quick, makes more mistakes', size: 1280835840, active: 1.3, rank: 1, sha: 'aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223', url: HF('unsloth/Qwen3.5-2B-GGUF', 'f6d5376be1edb4d416d56da11e5397a961aca8ae', 'Qwen3.5-2B-Q4_K_M.gguf') },
];
// The build everything was tested with. Its prompt cache crashes (0xc0000409) when it reloads an earlier prompt, and so does b13721's, so start() turns that off.
const RUNTIME = { tag: 'b12900', files: {
  x64: { size: 40135059, sha: '7434b12aca65439475cf5c91d7cc48d08c3e4ee13ca804aaab0dc21aae9e4585', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12900/llama-b12900-bin-win-vulkan-x64.zip' },
  arm64: { size: 13468265, sha: '3499abfcae5165ff9196c5097e2de0d23e8ea905db85382e7a96cbea17872340', url: 'https://github.com/ggml-org/llama.cpp/releases/download/b12900/llama-b12900-bin-win-cpu-arm64.zip' } } };

// ---- what this computer can run
export async function specs(dir) {
  if (process.env.CATMAIL_SPECS) return JSON.parse(process.env.CATMAIL_SPECS);
  const gpus = await new Promise(k => process.platform !== 'win32' ? k([]) : execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -ErrorAction SilentlyContinue | ForEach-Object { \"$($_.DriverDesc)|$($_.'HardwareInformation.qwMemorySize')\" }"], { windowsHide: true, timeout: 20000 }, (e, out) => k(e ? [] : out.split(/\r?\n/).filter(Boolean).map(l => { const [name, mem] = l.split('|'); return { name, vram: Number(mem) || 0 }; }))));
  // Built-in graphics borrow normal memory, so they do not count as extra room.
  const card = gpus.filter(g => g.vram > 2 * GB && !/iris|uhd|hd graphics|radeon\(tm\) graphics|vega \d+ graphics|microsoft basic/i.test(g.name)).sort((a, b) => b.vram - a.vram)[0];
  let disk = 0; try { const s = statfsSync(dir); disk = s.bavail * s.bsize; } catch {}
  return { ram: os.totalmem(), cpu: (os.cpus()[0]?.model || '').replace(/\((R|TM)\)/gi, '').replace(/^\d+th Gen /, '').trim(), cores: os.cpus().length, gpu: card?.name.replace(/\((R|TM)\)/gi, '') || gpus[0]?.name.replace(/\((R|TM)\)/gi, '') || null, vram: card?.vram || 0, disk, ok: process.platform === 'win32' && !!RUNTIME.files[process.arch] };
}
// Rates every model for this computer and marks the best one that will still feel quick.
export function advise(s, list = CATALOG) {
  const rated = list.map(m => {
    const need = m.size * 1.12 + 1 * GB, card = s.vram >= need, room = s.ram * 1.07 - 6.5 * GB >= m.size; // Windows and a browser need the rest
    return { m, fit: card ? 'fast' : !room ? 'no' : m.active <= 3.2 ? 'ok' : 'slow' };
  });
  const best = rated.filter(r => r.fit === 'fast' || r.fit === 'ok').sort((a, b) => b.m.rank - a.m.rank)[0] || rated.filter(r => r.fit === 'slow').sort((a, b) => a.m.rank - b.m.rank)[0];
  return { best: best?.m.id || null, fits: Object.fromEntries(rated.map(r => [r.m.id, r.fit])) };
}

// Turns a form into rules the model has to follow, without line breaks or indents, which saves about a third of the waiting.
export function rules(schema) {
  const out = [], lit = v => JSON.stringify(JSON.stringify(v)); let n = 0;
  const go = s => {
    if (s.anyOf) return '(' + s.anyOf.map(go).join(' | ') + ')'; if ('const' in s) return lit(s.const); if (s.enum) return '(' + s.enum.map(lit).join(' | ') + ')'; if (s.pattern) return 'date';
    if (s.type === 'null') return '"null"'; if (s.type === 'boolean') return '("true" | "false")'; if (s.type === 'string') return 'str';
    if (s.type === 'array') { const it = go(s.items), name = 'i' + n++; out.push(`${name} ::= ${it}`); const max = s.maxItems || 8, min = s.minItems || 0; let tail = ''; for (let k = max; k > Math.max(min, 1); k--) tail = `("," ${name}${tail && ' ' + tail})?`; const all = Array(Math.max(min, 1)).fill(name).join(' "," ') + (tail && ' ' + tail); return `"[" ${min ? all : `(${all})?`} "]"`; }
    const name = 'o' + n++; out.push(`${name} ::= "{" ${Object.entries(s.properties).map(([k, v]) => `${JSON.stringify(JSON.stringify(k) + ':')} " "? ${go(v)}`).join(' "," ')} "}"`); return name;
  };
  return `root ::= ${go(schema)}\n${out.join('\n')}\ndate ::= "\\"20" [0-9] [0-9] "-" [01] [0-9] "-" [0-3] [0-9] "\\""\nstr ::= "\\"" ch* "\\""\nch ::= [^"\\\\\\x00-\\x1F] | "\\\\" ["\\\\n]\n`;
}
const hash = file => new Promise((k, no) => { const h = createHash('sha256'); createReadStream(file, { highWaterMark: 4 << 20 }).on('data', d => h.update(d)).on('end', () => k(h.digest('hex'))).on('error', no); });

export class LocalError extends Error { constructor(code, message) { super(message); this.code = code; } }

export class Local {
  constructor(dir, { notify = () => {}, idle = 180000, catalog = CATALOG, runtime = RUNTIME.files[process.arch] } = {}) {
    this.dir = join(dir, 'ai'); this.notify = notify; this.idle = idle; this.catalog = catalog; this.rt = runtime; this.job = null; this.proc = null; this.queue = []; this.busy = false; this.secret = randomBytes(24).toString('hex'); this.error = null;
    this.model = null; process.on('exit', () => this.stop());
  }
  path(id) { return join(this.dir, id + '.gguf'); }
  get exe() { return process.env.CATMAIL_LLAMA || join(this.dir, 'llama-' + RUNTIME.tag, 'llama-server.exe'); }
  find(id) { return this.catalog.find(m => m.id === id); }
  installed(id) { return !!this.find(id) && existsSync(this.path(id)) && existsSync(this.exe); }
  get ready() { return !!this.model && this.installed(this.model); }
  async look() { mkdirSync(this.dir, { recursive: true }); this.specs ??= await specs(this.dir); this.notify(); return this.specs; }
  view() {
    const s = this.specs, a = s && advise(s, this.catalog);
    return { specs: s && { ram: Math.round(s.ram / 1024 ** 3), cpu: s.cpu, gpu: s.gpu, vram: Math.round(s.vram / 1024 ** 3), ok: s.ok }, best: a?.best || null, job: this.job && { id: this.job.id, done: this.job.done, total: this.job.total, phase: this.job.phase }, error: this.error,
      models: this.catalog.map(m => ({ id: m.id, name: m.name, by: m.by, note: m.note, size: m.size, fit: a?.fits[m.id] || 'ok', here: existsSync(this.path(m.id)), part: this.got(this.path(m.id)) })) };
  }

  // ---- getting a model
  async install(id) {
    const m = this.find(id); if (!m) throw new LocalError('model', 'That model is not on the list'); if (this.job) { if (this.job.id === id) return; throw new LocalError('busy', 'Another download is still running'); }
    if (!this.rt) throw new LocalError('pc', 'The free AI needs a 64-bit Windows computer');
    const stop = new AbortController(), job = this.job = { id, stop, done: 0, total: m.size + this.rt.size, phase: 'download' }; this.error = null;
    try {
      mkdirSync(this.dir, { recursive: true });
      const s = statfsSync(this.dir), left = existsSync(this.path(id)) ? 0 : m.size - this.got(this.path(id));
      if (s.bavail * s.bsize < left + 2 * GB) throw new LocalError('disk', `Not enough free space. This needs ${Math.ceil((left + 2 * GB) / GB)} GB free`);
      this.notify();
      if (!existsSync(this.exe)) {
        const zip = join(this.dir, 'runtime.zip'); await this.fetch(this.rt, zip, job); const to = join(this.dir, 'llama-' + RUNTIME.tag); mkdirSync(to, { recursive: true });
        await new Promise((k, no) => execFile(join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', to], { windowsHide: true }, e => e ? no(new LocalError('unpack', 'The download could not be unpacked. Try again')) : k())); rmSync(zip, { force: true });
      }
      job.base = this.rt.size; if (!existsSync(this.path(id))) await this.fetch(m, this.path(id), job);
    } catch (e) {
      if (!stop.signal.aborted) this.error = e instanceof LocalError ? e.message : 'The download stopped. Check your internet connection and press Continue'; if (!(e instanceof LocalError) && !stop.signal.aborted) console.error('download', e.message); throw e;
    } finally { this.job = null; this.notify(); }
  }
  // Fetches in pieces over several connections, because one alone is often held back. Finished pieces are remembered, so it can continue later.
  async fetch(f, to, job) {
    const part = to + '.part', list = part + '.json', base = job.base || 0, PIECE = this.piece || 32 << 20, signal = job.stop.signal, n = Math.max(1, Math.ceil(f.size / PIECE));
    let have; try { have = new Set(JSON.parse(readFileSync(list, 'utf8'))); } catch { have = new Set(); } if (!existsSync(part)) have.clear();
    const len = i => Math.min(PIECE, f.size - i * PIECE), todo = [...Array(n).keys()].filter(i => !have.has(i)), live = new Map(); let said = 0;
    const tell = force => { job.done = base + [...have].reduce((a, i) => a + len(i), 0) + [...live.values()].reduce((a, b) => a + b, 0); if (force || Date.now() - said > 500) { said = Date.now(); this.notify({ quiet: true, job: { id: job.id, done: job.done, total: job.total, phase: job.phase } }); } };
    tell(true); const fd = await open(part, have.size ? 'r+' : 'w'), dead = new AbortController(), any = AbortSignal.any([signal, dead.signal]);
    const worker = async () => {
      for (let i; (i = todo.shift()) !== undefined;) for (let tries = 0; ; tries++) {
        try {
          const from = i * PIECE, r = await fetch(f.url, { headers: { range: `bytes=${from}-${from + len(i) - 1}` }, signal: AbortSignal.any([any, AbortSignal.timeout(300000)]) });
          if (r.status !== 206 && !(r.status === 200 && n === 1)) throw new Error('status ' + r.status);
          let at = 0; for await (const c of r.body) { if (at + c.length > len(i)) throw new Error('too long'); await fd.write(c, 0, c.length, from + at); at += c.length; live.set(i, at); tell(); }
          if (at !== len(i)) throw new Error('cut short'); live.delete(i); have.add(i); writeFileSync(list, JSON.stringify([...have])); break;
        } catch (e) { live.delete(i); if (any.aborted || tries >= 6) throw e; await new Promise(k => setTimeout(k, 1000 * 2 ** Math.min(tries, 4))); }
      }
    };
    try { await Promise.all(Array.from({ length: Math.min(8, n) }, () => worker().catch(e => { dead.abort(); throw e; }))); } finally { await fd.close(); }
    job.phase = 'check'; tell(true);
    if (await hash(part) !== f.sha) { this.scrap(to); throw new LocalError('damaged', 'The download was damaged, so it was thrown away. Try again'); }
    renameSync(part, to); rmSync(list, { force: true }); job.phase = 'download';
  }
  got(to) { try { return JSON.parse(readFileSync(to + '.part.json', 'utf8')).length * (this.piece || 32 << 20); } catch { return 0; } }
  scrap(to) { rmSync(to + '.part', { force: true }); rmSync(to + '.part.json', { force: true }); }
  cancel() { this.job?.stop.abort(); }
  remove(id) { if (!this.find(id)) return; if (this.model === id) this.stop(); rmSync(this.path(id), { force: true }); this.scrap(this.path(id)); this.notify(); }
  use(id) { if (this.model !== id) { this.stop(); this.model = id; } }

  // ---- running it
  async start() {
    if (this.proc) return this.up;
    if (!this.ready) throw new LocalError('none', 'Download the free AI first');
    // If CatMail was closed abruptly last time, its helper may still be holding memory.
    const pidf = join(this.dir, 'pid'); try { spawnSync('taskkill', ['/F', '/PID', String(Number(readFileSync(pidf, 'utf8'))), '/FI', 'IMAGENAME eq llama-server.exe'], { windowsHide: true }); } catch {}
    this.port = await new Promise((k, no) => { const s = createServer().once('error', no).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => k(port)); }); });
    const js = process.env.CATMAIL_LLAMA?.endsWith('.js'), args = ['-m', this.path(this.model), '--host', '127.0.0.1', '--port', String(this.port), '-c', '8192', '-np', '1', '--no-ui', '--jinja', '--reasoning-budget', '0', '--offline', '--cache-ram', '0'];
    if (this.closed) throw new LocalError('none', 'CatMail is closing');
    let tail = ''; const p = this.proc = spawn(js ? process.execPath : this.exe, js ? [this.exe, ...args] : args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LLAMA_API_KEY: this.secret } });
    p.stderr.on('data', d => { tail = (tail + d).slice(-1500); }); try { writeFileSync(pidf, String(p.pid)); } catch {}
    const gone = new Promise((_, no) => { p.on('error', no); p.on('exit', code => no(new Error('exit ' + code))); }); gone.catch(() => {}); p.on('exit', (code, sig) => { if (!p.killed) console.error('free ai stopped by itself', code == null ? sig : '0x' + (code >>> 0).toString(16), tail.slice(-900)); if (this.proc === p) this.proc = null; });
    this.gone = gone;
    this.up = Promise.race([gone, (async () => { for (let i = 0; i < 600 && this.proc === p; i++) { if (await fetch(`http://127.0.0.1:${this.port}/health`).then(r => r.ok).catch(() => false)) return; await new Promise(k => setTimeout(k, 250)); } throw new Error('timeout'); })()]).catch(e => { console.error('free ai', e.message, tail.slice(-600)); this.stop(); throw new LocalError('start', 'The free AI could not start. Close some other programs, or pick a smaller model in Settings'); });
    return this.up;
  }
  close() { this.closed = true; this.cancel(); this.stop(); }
  stop() { clearTimeout(this.rest); const p = this.proc; this.proc = null; p?.kill(); }
  // One question at a time. Something the person is waiting for goes ahead of background sorting.
  ask(system, schema, input, { max = 700, temp = .2, first = false } = {}) {
    return new Promise((ok, no) => { const j = { run: () => this.chat(system, schema, input, max, temp), ok, no }; first ? this.queue.unshift(j) : this.queue.push(j); this.next(); });
  }
  async next() {
    if (this.busy || !this.queue.length) return; this.busy = true; clearTimeout(this.rest); const j = this.queue.shift();
    // If the helper stops halfway, it is started again and asked once more.
    const lost = e => !(e instanceof LocalError) && !this.closed && (/^E(CONN|PIPE)/.test(e.code || '') || /^exit /.test(e.message));
    try { j.ok(await j.run().catch(e => { if (!lost(e)) throw e; return Promise.race([this.gone, new Promise(k => setTimeout(k, 1000))]).catch(() => {}).then(() => { console.error('free ai restarted after', e.code || e.message); this.stop(); return j.run(); }); })); } catch (e) { j.no(e); } finally { this.busy = false; if (this.queue.length) this.next(); else { this.rest = setTimeout(() => this.stop(), this.idle); this.rest.unref(); } }
  }
  async chat(system, schema, input, max, temp) {
    await this.start();
    const body = JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: input }], grammar: rules(schema), chat_template_kwargs: { enable_thinking: false }, max_tokens: max, temperature: temp, cache_prompt: true });
    // Plain http, because fetch gives up after five minutes and an old computer may need longer.
    const r = await Promise.race([this.gone, new Promise((k, no) => { const q = http.request({ host: '127.0.0.1', port: this.port, path: '/v1/chat/completions', method: 'POST', agent: false, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), authorization: 'Bearer ' + this.secret } }, s => { let t = ''; s.setEncoding('utf8').on('data', d => { t += d; }).on('end', () => s.statusCode === 200 ? k(t) : no(new Error(`status ${s.statusCode} ${t.slice(0, 200)}`))); }); q.setTimeout(900000, () => q.destroy(new Error('timeout'))); q.on('error', no); q.end(body); })]);
    const j = JSON.parse(r); this.last = j.timings; if (j.choices[0].finish_reason !== 'stop') throw new Error('cut off'); return JSON.parse(j.choices[0].message.content);
  }
}
