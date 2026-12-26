import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { timingSafeEqual } from 'node:crypto';
import { defaultDir, Vault } from './vault.js';
import { addShortcut } from './shortcut.js';
import { Updater } from './update.js';
import { Engine, UserError, AiError } from './engine.js';
import { MODELS } from './ai.js';
import { HttpError } from './mail.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), WEB = join(ROOT, 'web');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const FONTS = join(ROOT, 'node_modules/@fontsource-variable/schibsted-grotesk/files');
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const same = (a, b) => { const x = Buffer.from(String(a || '')), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const page = (title, text) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>CatMail</title><style>body{font:16px/24px system-ui;margin:0;min-height:100vh;display:grid;place-content:center;padding:24px;background:#f8f8f9;color:#17181a}main{max-width:420px}h1{font-size:28px;line-height:36px;font-weight:500;margin:0 0 8px}p{margin:0;color:#505257}@media(prefers-color-scheme:dark){body{background:#141415;color:#ededed}p{color:#a9a9ae}}</style><main><h1>${esc(title)}</h1><p>${esc(text)}</p></main></html>`;

export function createApp({ vault, port, idleExit, root = ROOT, data = vault.dir, quit }) {
  const session = vault.session(), clients = new Set();
  let pending = null, extra = [];
  const notify = x => { if (x?.quiet) { for (const c of clients) c.write(`data: ${JSON.stringify({ job: x.job, up: x.up })}\n\n`); return; } if (x) extra.push(x); pending ??= setTimeout(() => { pending = null; for (const e of [...extra, { changed: 1 }]) for (const c of clients) c.write(`data: ${JSON.stringify(e)}\n\n`); extra = []; }, 60); };
  const engine = new Engine(vault, { notify, port });
  engine.local.look().then(() => { const w = engine.settings.localWant; if (w && engine.local.find(w)) engine.setup(w); }).catch(e => console.error('specs', e.message));
  const updates = new Updater({ root, data, settings: () => engine.settings, notify: () => notify(), progress: up => notify({ quiet: true, up }), busy: () => engine.outbox.size > 0, quit });
  const body = async req => { let n = 0; const l = []; for await (const c of req) { n += c.length; if (n > 2e6) throw new UserError('That is too large'); l.push(c); } return l.length ? JSON.parse(Buffer.concat(l).toString('utf8')) : {}; };
  const post = {
    '/api/connect': b => engine.startConnect(b), '/api/sample': () => engine.openSample(), '/api/disconnect': b => engine.disconnect(b.id),
    '/api/switch': b => { if (!engine.box(b.id)) throw new UserError('That account is not connected'); engine.save({ active: b.id }); engine.run(b.id); },
    '/api/check': () => { engine.run(); }, '/api/act': b => engine.act(b), '/api/undo': b => engine.undo(b.id), '/api/draft': b => engine.draft(b), '/api/draft/save': b => engine.saveDraft(b), '/api/send': b => engine.send(b),
    '/api/mine': b => engine.saveMine(b), '/api/mine/drop': b => engine.dropMine(b), '/api/search': b => engine.search(b),
    '/api/style': async b => { const x = engine.need(); if (x.acct.type === 'sample') throw new UserError('Connect your own email to learn your style'); if (b.notes != null) { engine.touch(x, { style: { summary: [], guide: '', count: 0, ...x.acct.style, notes: String(b.notes).slice(0, 2000) } }); engine.notify(); } else { try { await engine.learnStyle(x, true); } catch (e) { throw e instanceof UserError ? e : engine.ai.explain(e); } finally { engine.notify(); } } },
    '/api/update/check': async () => { try { await updates.check(); } catch { throw new UserError('GitHub could not be reached. Check your internet connection and try again'); } }, '/api/update/get': () => { const no = updates.refuse(); if (no) throw new UserError(no); updates.install(); }, '/api/update/seen': () => { updates.done = null; },
    '/api/ai/get': b => engine.setup(b.id), '/api/ai/use': b => engine.pick(b.id), '/api/ai/stop': () => engine.stopSetup(), '/api/ai/drop': b => engine.dropModel(b.id), '/api/ai/later': () => engine.save({ asked: true }),
    '/api/key': async b => { const k = String(b.key || '').trim(); if (k) { if (!/^sk-ant-[\w-]{20,}$/.test(k)) throw new UserError('That does not look like a Claude API key. It starts with sk-ant-'); await engine.ai.check(k); } engine.aiError = null; engine.save({ apiKey: k, brain: k ? 'claude' : 'local' }); engine.run(); },
    '/api/settings': b => {
      const o = {};
      if ('name' in b) o.name = String(b.name).trim().slice(0, 80);
      if ('picture' in b) { if (b.picture !== null && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(b.picture)) throw new UserError('Use a PNG, JPEG or WebP picture'); o.picture = b.picture; }
      if (['light', 'dark', 'system'].includes(b.theme)) o.theme = b.theme;
      if (typeof b.side === 'boolean') o.side = b.side;
      if (typeof b.autoUpdate === 'boolean') o.autoUpdate = b.autoUpdate;
      if (MODELS[b.model]) o.model = b.model;
      if (b.brain === 'local' || (b.brain === 'claude' && engine.settings.apiKey)) { o.brain = b.brain; engine.aiError = null; }
      if ('dailyLimit' in b) { const n = Number(b.dailyLimit); if (!(n >= 0 && n <= 500)) throw new UserError('Use a limit between $0 and $500'); o.dailyLimit = n; if (engine.aiError?.code === 'limit') engine.aiError = null; }
      engine.save(o); if ('model' in o || 'dailyLimit' in o || 'brain' in o) engine.run(); if (o.autoUpdate) updates.maybe();
    },
  };
  const server = http.createServer(async (req, res) => {
    const send = (code, data, type = 'application/json', h = {}) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': CSP, ...h }); res.end(data); };
    const ok = d => send(200, JSON.stringify(d ?? {}));
    try {
      // Only this computer, and only under its own name, so other websites cannot reach in.
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return send(403, 'Forbidden', 'text/plain');
      const url = new URL(req.url, `http://${req.headers.host}`), path = url.pathname;
      if (path === '/health') return send(200, 'catmail', 'text/plain');
      if (path === '/oauth/callback') {
        try { const a = await engine.finishConnect(Object.fromEntries(url.searchParams)); return send(200, page('You’re connected', `${a.email} is now in CatMail. You can close this tab and go back to the app.`), TYPES['.html']); }
        catch (e) { console.error('connect', e.message); return send(400, page('That didn’t work', e instanceof UserError ? e.message : e instanceof HttpError ? 'The email provider refused the sign-in. Check that the client ID and secret were copied completely, then try again.' : e.message), TYPES['.html']); }
      }
      if (url.searchParams.has('k')) return same(url.searchParams.get('k'), session) ? send(302, '', 'text/plain', { location: '/', 'set-cookie': `catmail=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` }) : send(403, 'Forbidden', 'text/plain');
      if (!same(/(?:^|;\s*)catmail=([0-9a-f]+)/.exec(req.headers.cookie || '')?.[1], session)) return send(401, page('Open CatMail from its icon', 'For your privacy, this address only works when CatMail opens it. Double-click Start CatMail.'), TYPES['.html']);

      if (req.method === 'POST') {
        const o = req.headers.origin;
        if (![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(o) || !/^application\/json/.test(req.headers['content-type'] || '')) return send(403, 'Forbidden', 'text/plain');
        return Object.hasOwn(post, path) ? ok(await post[path](await body(req))) : send(404, 'Not found', 'text/plain');
      }
      if (path === '/api/state') return ok({ ...engine.state(), update: updates.view() });
      if (path === '/api/thread') return ok(engine.open(url.searchParams.get('tid')));
      if (path === '/api/html') {
        const pics = url.searchParams.get('pics') === '1';
        return send(200, `<!doctype html><meta charset="utf-8"><base target="_blank"><style>body{margin:16px;font:15px/1.6 system-ui;color:#17181a;background:#fff}img{max-width:100%}</style>` + engine.html(url.searchParams.get('id')), TYPES['.html'], { 'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; img-src data:${pics ? ' https:' : ''}; form-action 'none'; frame-ancestors 'self'; sandbox allow-popups allow-popups-to-escape-sandbox` });
      }
      if (path === '/api/file') { const f = await engine.file(url.searchParams.get('id'), Number(url.searchParams.get('i'))); return send(200, f.data, 'application/octet-stream', { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.name).replace(/'/g, '%27')}` }); }
      if (path === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); res.write('retry: 2000\n\n'); clients.add(res); left = Date.now();
        const beat = setInterval(() => res.write(': \n\n'), 25000); req.on('close', () => { clearInterval(beat); clients.delete(res); left = Date.now(); }); return;
      }
      const file = path === '/' ? join(WEB, 'index.html') : path.startsWith('/fonts/') ? join(FONTS, normalize(path.slice(7))) : join(WEB, normalize(path));
      if (!(file.startsWith(WEB) || file.startsWith(FONTS)) || !TYPES[extname(file)] || !existsSync(file)) return send(404, 'Not found', 'text/plain');
      send(200, readFileSync(file), TYPES[extname(file)], { 'cache-control': path.startsWith('/fonts/') ? 'max-age=31536000' : 'no-cache' });
    } catch (e) {
      const known = e instanceof UserError || e instanceof AiError;
      if (!known) console.error(req.url.split('?')[0], e.message);
      if (!res.headersSent) send(known ? 400 : 500, JSON.stringify({ error: known ? e.message : e instanceof HttpError ? 'Your email provider did not accept that. Try again in a moment' : 'Something went wrong. Try again', code: e.code }));
    }
  });
  let left = Date.now();
  const timers = [setInterval(() => { if (clients.size) for (const a of engine.accounts.values()) engine.run(a.id); }, 90000), setInterval(() => { if (clients.size) updates.maybe(); }, 600000)];
  if (idleExit) setTimeout(() => updates.maybe(), 5000).unref();
  // With the window closed there is nothing left to do, so CatMail stops instead of lingering in the background.
  if (idleExit) timers.push(setInterval(() => { if (!clients.size && !engine.outbox.size && !engine.local.job && !updates.job && Date.now() - left > idleExit) { vault.close(); process.exit(0); } }, 10000));
  timers.forEach(t => t.unref());
  return { server, engine, session, updates, close: () => { engine.local.close(); timers.forEach(clearInterval); server.closeAllConnections(); server.close(); } };
}

export function openWindow(url) {
  if (process.env.CATMAIL_NO_WINDOW) return;
  const env = process.env, found = [env['ProgramFiles'] + '/Google/Chrome/Application/chrome.exe', env['ProgramFiles(x86)'] + '/Google/Chrome/Application/chrome.exe', env.LOCALAPPDATA + '/Google/Chrome/Application/chrome.exe', env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe', env['ProgramFiles'] + '/Microsoft/Edge/Application/msedge.exe'].find(p => existsSync(p));
  const [cmd, args] = found ? [found, [`--app=${url}`, '--window-size=1440,920']] : process.platform === 'win32' ? ['explorer.exe', [url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).unref();
}
if (process.argv[1] && fileURLToPath(import.meta.url) === normalize(process.argv[1])) {
  const port = Number(process.env.CATMAIL_PORT) || 4747;
  const vault = new Vault();
  const link = `http://127.0.0.1:${port}/?k=${vault.session()}`;
  if (!process.env.CATMAIL_NO_WINDOW) await addShortcut(ROOT, defaultDir());
  if (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1500) }).then(r => r.text()).catch(() => '') === 'catmail') { openWindow(link); vault.close(); }
  else {
    const app = createApp({ vault, port, idleExit: 120000, quit: () => { app.close(); vault.close(); process.exit(0); } });
    app.server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Another program is using port ${port}. Close it and try again.` : e.message); process.exit(1); });
    app.server.listen(port, '127.0.0.1', () => { openWindow(link); for (const a of app.engine.accounts.values()) app.engine.run(a.id); });
    for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { vault.close(); process.exit(0); });
  }
}
