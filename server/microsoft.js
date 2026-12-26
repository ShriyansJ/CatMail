import { call, HttpError, pool, htmlToText, tidy } from './mail.js';
const T = process.env.CATMAIL_TEST_URL;
const LOGIN = 'https://login.microsoftonline.com/common/oauth2/v2.0';
const TOKEN = T ? T + '/m/token' : LOGIN + '/token';
const API = T ? T + '/m' : 'https://graph.microsoft.com/v1.0/me';
const SCOPE = 'offline_access User.Read Mail.ReadWrite Mail.Send';
export const redirect = port => `http://localhost:${port}/oauth/callback`;
const form = o => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o) });
export const authUrl = ({ client, port, state, challenge }) => LOGIN + '/authorize?' + new URLSearchParams({
  client_id: client.id, redirect_uri: redirect(port), response_type: 'code', response_mode: 'query', state, code_challenge: challenge, code_challenge_method: 'S256', scope: SCOPE, prompt: 'select_account' });
const tok = (r, old) => ({ access: r.access_token, refresh: r.refresh_token || old, exp: Date.now() + r.expires_in * 1000 });
export const exchange = async ({ client, port, code, verifier }) => tok(await (await call(TOKEN, form({ client_id: client.id, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect(port), scope: SCOPE }))).json());
export const refresh = async (client, t) => tok(await (await call(TOKEN, form({ client_id: client.id, refresh_token: t.refresh, grant_type: 'refresh_token', scope: SCOPE }))).json(), t.refresh);
export async function profile(get) {
  const p = await (await get(`${API === T + '/m' ? API + '/me' : API}?$select=displayName,mail,userPrincipalName`)).json();
  let picture = null;
  try { const r = await get(`${API}/photo/$value`); picture = `data:${(r.headers.get('content-type') || 'image/jpeg').split(';')[0]};base64,${Buffer.from(await r.arrayBuffer()).toString('base64')}`; } catch { /* no photo set */ }
  const email = (p.mail || p.userPrincipalName).toLowerCase();
  return { email, name: p.displayName || email, picture };
}
// Immutable ids stay the same when a message moves between folders.
const P = { headers: { Prefer: 'IdType="ImmutableId"' } };
const J = (b, method = 'POST') => ({ method, headers: { ...P.headers, 'content-type': 'application/json' }, body: JSON.stringify(b) });
const FIELDS = 'id,conversationId,receivedDateTime,lastModifiedDateTime,from,toRecipients,ccRecipients,replyTo,subject,body,bodyPreview,isRead,isDraft,parentFolderId,hasAttachments,internetMessageId,internetMessageHeaders';
const adr = r => r?.emailAddress?.address ? { name: r.emailAddress.name || r.emailAddress.address.split('@')[0], email: r.emailAddress.address.toLowerCase() } : null;
const adrs = l => (l || []).map(adr).filter(Boolean);
async function folders(get) {
  const names = ['inbox', 'sentitems', 'deleteditems', 'junkemail', 'archive', 'drafts'];
  const ids = await Promise.all(names.map(n => get(`${API}/mailFolders/${n}?$select=id`, P).then(r => r.json()).then(j => j.id).catch(() => null)));
  return Object.fromEntries(names.map((n, i) => [ids[i], n]).filter(([k]) => k));
}
export function normalize(m, F) {
  const w = F[m.parentFolderId], html = m.body?.contentType === 'html' ? m.body.content : '';
  return { id: m.id, tid: m.conversationId, ts: Date.parse(m.receivedDateTime), from: adr(m.from) || { name: 'Unknown sender', email: '' }, to: adrs(m.toRecipients), cc: adrs(m.ccRecipients), replyTo: adrs(m.replyTo),
    subject: m.subject || '(no subject)', text: html ? htmlToText(html) : tidy(m.body?.content || ''), html: html.length < 400000 ? html : '', snippet: tidy(m.bodyPreview || ''),
    // Mail in the person's own folders still counts as inbox mail, only archive, bin and junk are out.
    f: { inbox: !['sentitems', 'deleteditems', 'junkemail', 'archive', 'drafts'].includes(w), unread: !m.isRead, sent: w === 'sentitems', trash: w === 'deleteditems', spam: w === 'junkemail', draft: !!m.isDraft },
    att: (m.att || []).map(a => ({ id: a.id, name: a.name, size: a.size, type: a.contentType })), msgId: m.internetMessageId || '', refs: '', list: (m.internetMessageHeaders || []).some(h => /^list-unsubscribe$/i.test(h.name)) };
}
export async function sync(get, cursor, { days = 60, max = 800, onProgress = () => {} } = {}) {
  const F = await folders(get), since = cursor || new Date(Date.now() - days * 864e5).toISOString();
  const field = cursor ? 'lastModifiedDateTime' : 'receivedDateTime', raw = [];
  let url = `${API}/messages?$top=50&$select=${FIELDS}&$filter=${field} ge ${since}&$orderby=${field} ${cursor ? 'asc' : 'desc'}`.replace(/ /g, '%20');
  while (url && raw.length < max) {
    const r = await (await get(url, P)).json();
    raw.push(...r.value); url = r['@odata.nextLink']; onProgress(raw.length, url ? max : raw.length);
  }
  await pool(raw.filter(m => m.hasAttachments && !m.isDraft), 4, async m => { m.att = (await (await get(`${API}/messages/${m.id}/attachments?$select=id,name,size,contentType,isInline`, P)).json()).value.filter(a => !a.isInline); });
  const newest = raw.reduce((t, m) => m.lastModifiedDateTime > t ? m.lastModifiedDateTime : t, cursor || since);
  return { messages: raw.filter(m => !m.isDraft).map(m => normalize(m, F)), removed: [], flags: [], cursor: newest, full: !cursor };
}
const move = (get, ids, to) => pool(ids, 4, id => get(`${API}/messages/${id}/move`, J({ destinationId: to })));
export const archive = (get, ids, undo) => move(get, ids, undo ? 'inbox' : 'archive');
export const trash = (get, ids, undo) => move(get, ids, undo ? 'inbox' : 'deleteditems');
export const markRead = (get, ids) => pool(ids, 4, id => get(`${API}/messages/${id}`, J({ isRead: true }, 'PATCH')));
const R = l => (l || []).map(a => ({ emailAddress: { address: a.email, name: a.name } }));
export async function send(get, m) {
  const body = { contentType: 'Text', content: m.text };
  if (!m.replyId) return void await get(`${API}/sendMail`, J({ message: { subject: m.subject, body, toRecipients: R(m.to), ccRecipients: R(m.cc) } }));
  const d = await (await get(`${API}/messages/${m.replyId}/createReply`, J({}))).json();
  await get(`${API}/messages/${d.id}`, J({ body, subject: m.subject, toRecipients: R(m.to), ccRecipients: R(m.cc) }, 'PATCH'));
  await get(`${API}/messages/${d.id}/send`, { method: 'POST', headers: P.headers });
}
export async function attachment(get, mid, aid) { return Buffer.from(await (await get(`${API}/messages/${mid}/attachments/${aid}/$value`, P)).arrayBuffer()); }
export { HttpError };
