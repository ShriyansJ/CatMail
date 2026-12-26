import { call, HttpError, pool, parseAddress, parseAddresses, htmlToText, tidy, buildMime, unescapeHtml } from './mail.js';
const T = process.env.CATMAIL_TEST_URL;
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = T ? T + '/g/token' : 'https://oauth2.googleapis.com/token';
const API = T ? T + '/g' : 'https://gmail.googleapis.com/gmail/v1/users/me';
const ME = T ? T + '/g/userinfo' : 'https://openidconnect.googleapis.com/v1/userinfo';
export const redirect = port => `http://127.0.0.1:${port}/oauth/callback`;
const form = o => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });

export const authUrl = ({ client, port, state, challenge }) => AUTH + '?' + new URLSearchParams({
  client_id: client.id, redirect_uri: redirect(port), response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256',
  scope: 'openid email profile https://www.googleapis.com/auth/gmail.modify', access_type: 'offline', prompt: 'consent' });
export async function exchange({ client, port, code, verifier }) {
  const r = await (await call(TOKEN, form({ client_id: client.id, client_secret: client.secret || '', code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect(port) }))).json();
  if (r.scope && !r.scope.includes('gmail.modify')) throw new Error('Gmail access was not ticked on the Google screen. Try again and tick every box.');
  return { access: r.access_token, refresh: r.refresh_token, exp: Date.now() + r.expires_in * 1000 };
}
export async function refresh(client, tokens) {
  const r = await (await call(TOKEN, form({ client_id: client.id, client_secret: client.secret || '', refresh_token: tokens.refresh, grant_type: 'refresh_token' }))).json();
  return { access: r.access_token, refresh: r.refresh_token || tokens.refresh, exp: Date.now() + r.expires_in * 1000 };
}
export async function profile(get) {
  const p = await (await get(ME)).json();
  return { email: p.email.toLowerCase(), name: p.name || p.email, picture: p.picture || null };
}

const b64 = s => Buffer.from(s || '', 'base64url').toString('utf8');
const flags = l => ({ inbox: l.includes('INBOX'), unread: l.includes('UNREAD'), sent: l.includes('SENT'), trash: l.includes('TRASH'), spam: l.includes('SPAM'), draft: l.includes('DRAFT') });
export function normalize(m) {
  const H = {}; for (const h of m.payload?.headers || []) H[h.name.toLowerCase()] ??= h.value;
  let text = '', html = ''; const att = [];
  (function walk(p) {
    if (!p) return;
    if (p.filename && p.body?.attachmentId) att.push({ id: p.body.attachmentId, name: p.filename, size: p.body.size || 0, type: p.mimeType });
    else if (p.mimeType === 'text/plain') text += b64(p.body?.data);
    else if (p.mimeType === 'text/html') html += b64(p.body?.data);
    (p.parts || []).forEach(walk);
  })(m.payload);
  const body = tidy(text) || (html ? htmlToText(html) : '');
  return { id: m.id, tid: m.threadId, ts: +m.internalDate, from: parseAddress(H.from) || { name: 'Unknown sender', email: '' }, to: parseAddresses(H.to), cc: parseAddresses(H.cc),
    replyTo: parseAddresses(H['reply-to']), subject: H.subject || '(no subject)', text: body, html: html.length < 400000 ? html : '', snippet: tidy(unescapeHtml(m.snippet || '')), f: flags(m.labelIds || []), att, msgId: H['message-id'] || '', refs: H.references || '', list: !!H['list-unsubscribe'] };
}
const one = (get, id) => get(`${API}/messages/${id}?format=full`).then(r => r.json()).then(normalize).catch(e => { if (e instanceof HttpError && e.status === 404) return null; throw e; });

// The first time, emails are handed over in small batches, newest first, and ones already saved are skipped. So a stop halfway loses nothing.
export async function sync(get, cursor, { days = 60, max = 800, onProgress = () => {}, onBatch = () => {}, have = () => false, start = null, onStart = () => {} } = {}) {
  if (cursor) {
    try { return await changes(get, cursor); } catch (e) { if (!(e instanceof HttpError && e.status === 404)) throw e; have = () => false; start = null; }
  }
  const next = start || (await (await get(`${API}/profile`)).json()).historyId; if (!start) onStart(next);
  const ids = []; let page = '';
  do {
    const r = await (await get(`${API}/messages?maxResults=250&q=${encodeURIComponent(`newer_than:${days}d -in:chats -in:drafts`)}${page && '&pageToken=' + page}`)).json();
    ids.push(...(r.messages || []).map(m => m.id)); page = r.nextPageToken || '';
  } while (page && ids.length < max);
  const want = ids.slice(0, max), left = want.filter(id => !have(id)); let done = want.length - left.length; onProgress(done, want.length);
  for (let i = 0; i < left.length; i += 25) onBatch((await pool(left.slice(i, i + 25), 6, async id => { const m = await one(get, id); onProgress(++done, want.length); return m; })).filter(Boolean));
  return { messages: [], removed: [], flags: [], cursor: next, full: true };
}
async function changes(get, start) {
  const add = new Set(), gone = new Set(), lab = new Map(); let page = '', cursor = start;
  do {
    const r = await (await get(`${API}/history?startHistoryId=${start}&maxResults=500${page && '&pageToken=' + page}`)).json();
    for (const h of r.history || []) {
      for (const x of h.messagesAdded || []) if (!x.message.labelIds?.includes('DRAFT')) add.add(x.message.id);
      for (const x of h.messagesDeleted || []) gone.add(x.message.id);
      for (const x of [...(h.labelsAdded || []), ...(h.labelsRemoved || [])]) lab.set(x.message.id, x.message.labelIds || []);
    }
    cursor = r.historyId || cursor; page = r.nextPageToken || '';
  } while (page);
  const messages = (await pool([...add].filter(id => !gone.has(id)), 8, id => one(get, id))).filter(Boolean);
  return { messages, removed: [...gone], flags: [...lab].filter(([id]) => !add.has(id)).map(([id, l]) => ({ id, f: flags(l) })), cursor };
}
const json = b => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
export const archive = (get, ids, undo) => get(`${API}/messages/batchModify`, json({ ids, [undo ? 'addLabelIds' : 'removeLabelIds']: ['INBOX'] }));
export const markRead = (get, ids) => get(`${API}/messages/batchModify`, json({ ids, removeLabelIds: ['UNREAD'] }));
export const trash = (get, ids, undo) => pool(ids, 4, id => get(`${API}/messages/${id}/${undo ? 'untrash' : 'trash'}`, { method: 'POST' }));
export async function send(get, m) {
  const raw = Buffer.from(buildMime(m)).toString('base64url');
  await get(`${API}/messages/send`, json({ raw, ...(m.tid ? { threadId: m.tid } : {}) }));
}
export async function attachment(get, mid, aid) {
  // Gmail hands out fresh attachment ids on every read, and old ones still work for the same message.
  const r = await (await get(`${API}/messages/${mid}/attachments/${encodeURIComponent(aid)}`)).json();
  return Buffer.from(r.data, 'base64url');
}
