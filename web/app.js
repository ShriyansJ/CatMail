// CatMail's window. Email text is written by strangers, so every value goes through h`` which escapes it.
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const put = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(put).join('') : v === false || v == null ? '' : esc(v);
const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? put(v[i]) : ''), ''));
const $ = (s, r = document) => r.querySelector(s);
const app = $('#app'), main = $('#main'), pane = $('#pane'), layer = $('#layer');

const ICON = {
  inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  all: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  categories: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M12 3v18"/>',
  followups: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  sent: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  drafts: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  archive: '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  back: '<path d="m12 19-7-7 7-7M19 12H5"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  todo: '<path d="M20 6 9 17l-5-5"/>',
  side: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  clip: '<path d="m21 11-8.6 8.6a5.5 5.5 0 0 1-7.8-7.8L13 3.4a3.7 3.7 0 0 1 5.2 5.2l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6L15 6.7"/>',
  fresh: '<path d="M12 4v11m0 0 4.5-4.5M12 15l-4.5-4.5"/><path d="M4 19h16"/>',
  close: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const ic = n => new Raw(`<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>`);
const TINT = ['#cfdbe6', '#e3d6c8', '#d3dfd0', '#e4d0d3', '#d6d6e2', '#dcdccb'];
function av(who, org, cls = '', pic) {
  if (pic) return h`<span class="av ${cls}" aria-hidden="true"><img src="${pic}" alt=""></span>`;
  const w = String(who || '?').replace(/^(Dr|Mr|Ms|Mrs|Prof|The|To)\.? /, '').split(/\s+/); let n = 0; for (const c of who || '') n += c.charCodeAt(0);
  return h`<span class="av ${org ? 'org' : ''} ${cls}" style="--a:${TINT[n % 6]}" aria-hidden="true">${([...w[0] || '?'][0] || '?').toUpperCase()}${w[1] && /\p{Lu}/u.test(w[1][0]) ? w[1][0] : ''}</span>`;
}

// ---- dates
const day0 = (d = new Date()) => +new Date(d.getFullYear(), d.getMonth(), d.getDate());
const gap = ts => Math.round((day0(new Date(ts)) - day0()) / 864e5);
const D = (ts, o) => new Date(ts).toLocaleDateString('en-GB', o);
const clock = ts => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const ago = ts => { const g = gap(ts); return g >= 0 ? clock(ts) : g === -1 ? 'Yesterday' : g > -7 ? D(ts, { weekday: 'long' }) : D(ts, { day: 'numeric', month: 'short', ...(new Date(ts).getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) }); };
const stamp = ts => { const g = gap(ts); return (g === 0 ? 'Today' : g === -1 ? 'Yesterday' : D(ts, { weekday: 'short', day: 'numeric', month: 'short' })) + ', ' + clock(ts); };
const parse = s => { const m = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d))?/.exec(s || ''); return m && { d: new Date(+m[1], m[2] - 1, +m[3]), h: m[4], m: m[5] }; };
const hour = p => { const n = +p.h % 12 || 12; return `${n}${p.m === '00' ? '' : ':' + p.m} ${+p.h < 12 ? 'am' : 'pm'}`; };
function due(s, lvl) {
  const p = parse(s); if (!p) return { t: lvl === 'low' ? 'No rush' : '', hot: false };
  const g = gap(p.d), t = p.h && p.h + p.m !== '0000' ? hour(p) : '';
  if (g < 0) return { t: `Was due ${g === -1 ? 'yesterday' : g > -7 ? D(p.d, { weekday: 'long' }) : D(p.d, { day: 'numeric', month: 'short' })}`, hot: true };
  return { t: g === 0 ? (t ? `By ${t} today` : 'Today') : g === 1 ? 'By tomorrow' : g < 7 ? `By ${D(p.d, { weekday: 'long' })}` : `By ${D(p.d, { day: 'numeric', month: 'short' })}`, hot: g <= 1 || lvl === 'urgent' };
}

// ---- state and server
const S = { view: 'inbox', sel: null, open: null, th: null, cat: 'Payments', fsel: null, menu: null, pop: false, find: null, write: null, connect: null, wide: null, orig: {}, all: {}, reply: {}, tab: null };
const UP = () => X.update, canUpdate = () => UP().available && !UP().source;
let X = null; // the latest state from the server
async function api(path, body) {
  const r = await fetch('/api/' + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw new Error('CatMail has stopped. Close this window and start it again'); });
  const j = await r.json().catch(() => ({ error: 'Open CatMail from its icon again' })); if (!r.ok) throw new Error(j.error || 'Something went wrong'); return j;
}
const go = p => p.catch(e => toast(e.message));
let pulling, again;
async function pull() {
  if (pulling) { again = true; return pulling; }
  pulling = (async () => { do { again = false; X = await api('state'); if (S.open) S.th = await api('thread?tid=' + encodeURIComponent(S.open)).catch(() => { S.open = null; return null; }); merge(); } while (again); })().finally(() => { pulling = null; });
  await pulling; render(true);
}
const cur = () => S.view === 'followups' ? fus().find(x => (x.tid || x.pid) === S.fsel || x.pid === S.fsel) : S.open ? S.th?.item || null : X.inbox?.find(x => x.tid === S.sel);
const fus = () => [...(X.follow || []), ...(X.promises || [])];
const box = () => X.account;

// ---- draft text: [[1|words]] marks an answer, {{1}} is a gap the person fills by picking an option
const src = e => e.draft ? e.draft.text ?? e.draft.body : '';
const chosen = (e, n) => { const q = e.draft?.questions?.[n - 1], p = e.draft?.picks?.[n]; return p == null ? null : q?.options?.[p]?.text ?? null; };
const plain = (e, fill = q => `[${q}]`) => src(e).replace(/\[\[\d+\|([\s\S]+?)\]\]/g, '$1').replace(/\{\{(\d+)\}\}/g, (m, n) => chosen(e, n) ?? fill(slot(e, n)));
const slot = (e, n) => (e.draft?.questions?.[n - 1]?.question || 'your answer').replace(/\?$/, '');
const waits = e => [...src(e).matchAll(/\{\{(\d+)\}\}/g)].some(m => chosen(e, m[1]) == null);
const rich = e => new Raw(put(src(e).split(/(\[\[\d+\|[\s\S]+?\]\]|\{\{\d+\}\})/).map(p => {
  let m = /^\[\[(\d+)\|([\s\S]+)\]\]$/.exec(p); if (m) return h`<mark data-n="${m[1]}">${m[2]}</mark>`;
  m = /^\{\{(\d+)\}\}$/.exec(p); if (!m) return p;
  const c = chosen(e, m[1]); return c == null ? h`<mark class="slot" data-n="${m[1]}">${slot(e, m[1])}</mark>` : h`<mark data-n="${m[1]}" data-pick="1">${c}</mark>`;
})));
function unrich(el, e) {
  let out = '';
  (function walk(n) {
    for (const c of n.childNodes) {
      if (c.nodeType === 3) out += c.nodeValue;
      else if (c.nodeName === 'BR') out += '\n';
      else if (c.nodeName === 'MARK') {
        const t = c.textContent, k = c.dataset.n; if (!t) continue;
        if (c.classList.contains('slot')) out += t === slot(e, k) ? `{{${k}}}` : t; else if (c.dataset.pick && t === chosen(e, k)) out += `{{${k}}}`; else out += `[[${k}|${t}]]`;
      } else { if (c.nodeName === 'DIV' && out && !out.endsWith('\n')) out += '\n'; walk(c); }
    }
  })(el);
  return out.replace(/\u00a0/g, ' ');
}

// ---- shell
const LIVE = () => innerWidth - (slim() ? 64 : 240) - 436 >= 520;
const slim = () => innerWidth <= 820 ? !S.wide : X?.settings.side === false;
function side() {
  const n = [['inbox', 'Inbox', X.inbox.length], ['all', 'All mail'], ['categories', 'Categories'], ['followups', 'Follow-ups', X.follow.length + X.promises.length], ['sent', 'Sent'], ['drafts', 'Drafts', drafts().length], ['archive', 'Archive']], open = !slim();
  return h`<div class="brand"><span><img src="/icon.svg" width="24" height="24" alt="">CatMail</span><button class="ib" data-do="side" aria-expanded="${open}" aria-label="${open ? 'Shrink sidebar' : 'Expand sidebar'}" title="${open ? 'Shrink' : 'Expand'} sidebar, Ctrl B">${ic('side')}</button></div>
  <nav class="nav" aria-label="Main">${n.map(([k, l, c]) => h`<button data-view="${k}" title="${open ? '' : l}" aria-label="${l}${c ? ', ' + c : ''}" class="${c ? 'has' : ''}" ${S.view === k ? new Raw('aria-current="page"') : ''}>${ic(k)}<span>${l}</span>${c ? h`<i>${c}</i>` : ''}</button>`)}</nav>
  <div class="foot">${box().type === 'sample' ? h`<p class="sample">These emails are made up. Connect your own from your picture, top right</p>` : ''}${canUpdate() ? h`<button class="fresh" data-view="news" aria-label="Update to CatMail ${UP().available}" title="Update to CatMail ${UP().available}">${ic('fresh')}<span>Update ready</span></button>` : ''}</div>`;
}
const myName = () => X.settings.name || box()?.name || 'You', myPic = () => X.settings.picture || box()?.picture;
function status() {
  const s = X.status || {}; if (box().type === 'sample') return 'Sample emails';
  if (s.of && s.phase !== 'idle') return `${s.wait ? 'Waiting for Google' : 'Getting mail'}, ${s.got} of ${s.of}`; if (s.phase === 'sync') return 'Checking for mail'; if (s.phase === 'think') return s.total && s.done < s.total ? `Sorting, ${s.done} of ${s.total}` : 'Writing drafts';
  return s.error ? 'Not up to date' : s.at ? `Checked ${Date.now() - s.at < 90000 ? 'just now' : clock(s.at)}` : 'Check for mail';
}
function topbar() {
  const face = h`<button class="face" data-do="menu" aria-expanded="${S.pop}" aria-label="Your profile and settings" title="Profile and settings">${av(myName(), 0, '', myPic())}</button>`;
  if (!box()) return h`<b class="brand" style="padding:0"><span><img src="/icon.svg" width="24" height="24" alt="">CatMail</span></b><span class="gap"></span>${face}`;
  return h`<button class="find" data-do="find">${ic('search')}<span>Search</span><kbd>Ctrl K</kbd></button><span class="gap"></span><button class="when sync" data-do="check" title="${X.status?.error || 'Check for new mail'}">${status()}</button><button class="btn sm new" data-do="write" aria-label="New email">${ic('drafts')}<span>New email</span></button>${face}`;
}
const accountRow = (a, on) => h`<button class="acct" data-switch="${a.id}" ${on ? new Raw('aria-current="true"') : ''}>${av(a.name, 0, '', a.picture)}<div><b>${a.email}</b><small class="${a.error ? 'bad' : ''}">${a.error ? 'Needs you to sign in again' : a.type === 'google' ? 'Gmail' : 'Outlook'}</small></div>${on ? ic('todo') : ''}</button>`;
const themes = () => h`<div class="seg" role="group" aria-label="Appearance">${[['light', 'Light'], ['dark', 'Dark'], ['system', 'Auto']].map(([k, l]) => h`<button data-theme-to="${k}" aria-pressed="${X.settings.theme === k}">${l}</button>`)}</div>`;
const popup = () => h`<div class="pop" role="dialog" aria-label="Profile">
  <div class="acct">${av(myName(), 0, '', myPic())}<div><b>${myName()}</b><small>${box()?.email || 'No email connected'}</small></div></div><hr>
  ${X.accounts.length ? h`<p class="t">Email accounts</p>${X.accounts.map(a => accountRow(a, a.id === box()?.id))}` : ''}
  <button class="acct" data-do="add"><span class="ib">${ic('plus')}</span><div>${X.accounts.length ? 'Add another email' : 'Connect your email'}</div></button><hr>
  <p class="t">Appearance</p>${themes()}
  <button class="acct" data-view="settings"><div>Settings</div></button>
  <button class="acct" data-view="news"><div>${canUpdate() ? `Update to CatMail ${UP().available}` : 'What’s new'}</div></button></div>`;

// ---- screens
const flat = s => s.replace(/\s+/g, ' ').trim();
function row(e) {
  const d = due(e.due, e.lvl), p = e.kind !== 'reply' ? (e.kind === 'action' ? 'No reply needed, but there is something to do' : 'Just needs a read') : e.draft ? flat(plain(e)) : e.writing ? 'Writing a reply' : 'No reply written yet';
  return h`<button class="row ${e.lvl}" data-row="${e.tid}" aria-pressed="${LIVE() && S.sel === e.tid}">${av(e.who, e.org)}<span><span class="from"><b>${e.who}</b>&ensp;${e.subj}</span><span class="ask">${e.ask}</span>${e.sum ? h`<span class="sum">${e.sum}</span>` : ''}<span class="why">${e.why}</span><span class="rep">${ic(e.kind === 'reply' ? 'reply' : 'todo')}<em>${p}</em></span></span><span class="meta">${d.t ? h`<b class="${d.hot ? 'hot' : ''}">${d.t}</b>` : ''}${ago(e.ts)}</span></button>`;
}
function banner() {
  const e = X.ai.error; if (box().type === 'sample') return '';
  if (box().error === 'signin') return h`<div class="note"><p>Your sign-in for ${box().email} has run out, so no new mail is coming in</p><button class="btn sm" data-reconnect="${box().id}">Sign in again</button></div>`;
  if (local().job) return h`<div class="note">${bar()}</div>`;
  if (!X.ai.source) return h`<div class="note"><p>${local().error || 'Your mail is here, but it isn’t sorted or drafted until you download the free AI'}</p><button class="btn sm" data-view="settings" data-at="ai">Set it up</button></div>`;
  if (e) return h`<div class="note"><p>${e.message}</p>${['key', 'limit', 'credit', 'start', 'none'].includes(e.code) ? h`<button class="btn sm" data-view="settings" data-at="${X.settings.brain === 'claude' ? 'claude' : 'ai'}">Settings</button>` : ''}</div>`;
  return X.status?.error ? h`<div class="note"><p>${X.status.error}</p><button class="btn sm" data-do="check">Try again</button></div>` : '';
}
function inbox() {
  const l = X.inbox, u = X.unsure, busy = X.status?.phase !== 'idle' && X.status, rest = X.mail.filter(m => !m.needs).length - u.length;
  if (!l.length && !u.length) return h`<div class="wrap">${banner()}<div class="empty"><h1>${busy && (!X.total || busy.of) ? 'Getting your mail' : X.status?.error && !X.total ? 'Your mail isn’t here yet' : busy?.phase === 'think' ? 'Sorting your mail' : !X.ai.source && box().type !== 'sample' ? 'Your inbox isn’t sorted yet' : 'Nothing needs you'}</h1><p class="lede">${busy?.of ? h`${busy.got} of ${busy.of} emails so far. Google limits how fast apps can read mail, so the first time takes a few minutes. They show up in <button class="link" data-view="all">All mail</button> as they arrive` : busy ? 'The first time takes a few minutes. You can leave this open' : X.status?.error && !X.total ? 'CatMail keeps trying by itself' : h`Emails that need a reply or a decision show up here. Everything else is in <button class="link" data-view="all">All mail</button>`}</p></div></div>`;
  return h`<div class="wrap">${banner()}<div class="head"><h1>${l.length} ${l.length === 1 ? 'email needs' : 'emails need'} you</h1><p class="lede"><button class="link" data-view="categories">${rest} others are sorted</button>${u.length ? `, and ${u.length} at the bottom ${u.length === 1 ? 'needs' : 'need'} a second look` : ''}</p></div>
  ${[['urgent', 'Urgent'], ['important', 'Important'], ['low', 'Low priority']].map(([k, t]) => { const r = l.filter(e => e.lvl === k); return r.length ? h`<section class="grp"><h2>${t}<span>${r.length}</span></h2>${r.map(row)}</section>` : ''; })}
  ${u.length ? h`<section class="grp"><h2>Not sure about these<span>${u.length}</span></h2>${u.map(e => h`<div class="unsure">${av(e.who, e.org)}<div><span class="from"><b>${e.who}</b>&ensp;<button class="link" data-mail="${e.tid}">${e.subj}</button></span><p>${e.why}</p></div><div class="pair" style="flex:none"><button class="btn sm" data-act="needs" data-tid="${e.tid}">Needs me</button><button class="btn sm" data-act="notme" data-tid="${e.tid}">Doesn’t</button></div></div>`)}</section>` : ''}</div>`;
}
const URLS = /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])/g;
const linked = s => s.split(URLS).map((p, i) => i % 2 ? h`<a href="${p}" target="_blank" rel="noopener noreferrer">${p.length > 70 ? p.slice(0, 67) + '…' : p}</a>` : p);
function marked(text, qs) {
  const hits = []; (qs || []).forEach((q, i) => { if (!q.quote?.trim()) return; const m = new RegExp(q.quote.trim().split(/\s+/).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'i').exec(text); if (m && !hits.some(x => m.index < x.b && m.index + m[0].length > x.a)) hits.push({ a: m.index, b: m.index + m[0].length, n: i + 1 }); });
  hits.sort((x, y) => x.a - y.a); let at = 0; const out = [];
  for (const x of hits) { out.push(linked(text.slice(at, x.a)), h`<mark data-n="${x.n}">${text.slice(x.a, x.b)}</mark>`); at = x.b; }
  return [...out, linked(text.slice(at))];
}
const kb = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1000)) + ' KB';
function convo() {
  const t = S.th; if (!t) return h`<div class="wrap"><div class="convo"><p class="lede">Opening</p></div></div>`;
  const e = t.item, needs = t.verdict === 'needs';
  return h`<div class="wrap"><div class="convo"><div class="bar"><button class="btn sm" data-do="back">${ic('back')}Back</button>${needs ? h`<button class="btn sm" data-act="less" data-tid="${t.tid}">Less urgent</button><button class="btn sm" data-act="notme" data-tid="${t.tid}">Doesn’t need me</button>` : h`<button class="btn sm" data-act="needs" data-tid="${t.tid}">Needs me</button>`}<button class="btn sm" data-act="archive" data-tid="${t.tid}">Archive</button><button class="btn sm" data-act="trash" data-tid="${t.tid}">Delete</button></div>
  <h1>${t.subj}</h1>${needs && e ? h`<p class="reason">${e.why}</p>` : h`<div style="height:24px"></div>`}
  ${t.msgs.map(m => h`<article class="msg ${m.last ? '' : 'old'}">${av(m.who, m.org, '', m.mine ? myPic() : null)}<div><header><b title="${m.email}">${m.mine ? 'You' : m.who}</b><span>${stamp(m.ts)}</span></header>
    ${S.orig[m.id] ? h`<iframe class="orig" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" title="Original email" src="/api/html?id=${encodeURIComponent(m.id)}${S.orig[m.id] === 2 ? '&pics=1' : ''}"></iframe>` : h`<div class="body">${m.last && !m.mine ? marked(m.text, e?.draft?.questions) : linked(m.text)}</div>`}
    ${m.html ? h`<div class="under"><button class="link" data-orig="${m.id}">${S.orig[m.id] ? 'Show as text' : 'Show original layout'}</button>${S.orig[m.id] === 1 ? h`<button class="link" data-pics="${m.id}">Load pictures, which can tell the sender you opened it</button>` : ''}</div>` : ''}
    ${m.att.length ? h`<div class="files">${m.att.map(a => h`<a class="btn sm" href="/api/file?id=${encodeURIComponent(m.id)}&i=${a.i}" download>${ic('clip')}${a.name}, ${kb(a.size)}</a>`)}</div>` : ''}</div></article>`)}
  ${!LIVE() && e ? h`<div class="inlinepane">${sheet(e)}</div>` : ''}</div></div>`;
}
function sheet(e) {
  if (!e) return h`<div class="sheet"><div class="sh"><h2>Nothing selected</h2></div></div>`;
  if (e.pid) return h`<div class="sheet"><div class="sh"><h2>You promised ${e.who}</h2></div><div class="sb"><div class="draft" style="min-height:0;padding:8px 0 0"><mark>${e.quote}</mark></div><p class="voice">From your email on ${D(e.ts, { weekday: 'long', day: 'numeric', month: 'long' })}</p></div><div class="sf"><button class="btn pri" data-kept="${e.pid}">Mark as done</button><button class="btn" data-mail="${e.tid}">Open email</button></div></div>`;
  const f = 'nudge' in e, d = e.draft, open = S.open ? '' : h`<button class="btn sm" data-mail="${e.tid}">Open email</button>`, first = (e.toName || e.who || '').replace(/^(Dr|Mr|Ms|Mrs|Prof)\.? /, ''), name = e.org ? e.who : first.split(' ')[0];
  if (!f && e.kind !== 'reply' && !d && !S.reply[e.tid]) return h`<div class="sheet"><div class="sh"><h2>${e.kind === 'action' ? 'Something to do' : 'No reply needed'}</h2>${open}</div><div class="sb"><p style="padding-bottom:20px">${e.ask}</p>${e.facts.length ? h`<dl class="facts" style="margin:0">${e.facts.map(x => h`<dt>${x.label}</dt><dd>${x.value}</dd>`)}</dl>` : ''}<p class="voice">${e.kind === 'action' ? 'For payments and passwords, go to the website yourself instead of using a link in the email' : e.why}</p></div><div class="sf"><button class="btn pri" data-act="done" data-tid="${e.tid}">Mark as done</button><button class="btn" data-reply="${e.tid}">Reply anyway</button></div></div>`;
  const w = waits(e), empty = !flat(plain(e)), can = X.ai.source || box().type === 'sample', T = d?.tone || 'base';
  return h`<div class="sheet"><div class="sh"><h2>${f ? 'Follow up with' : 'Reply to'} ${name}</h2>${open}</div><div class="sb">
  <p class="to">To ${e.to}${e.others ? h`<label><input type="checkbox" data-all="${e.tid}" ${S.all[e.tid] ? new Raw('checked') : ''}>and ${e.others} ${e.others === 1 ? 'other' : 'others'}</label>` : ''}</p>
  ${f && e.when ? h`<div class="qs"><p>${e.when}</p></div>` : d?.questions?.length ? h`<div class="qs">${d.questions.map((q, i) => h`<div class="q"><span class="n">${i + 1}</span><div><p>${q.question}</p>${q.options.length ? h`<div class="opts">${q.options.map((o, j) => h`<button class="btn sm" data-pick="${j}" data-q="${i + 1}" aria-pressed="${d.picks?.[i + 1] === j}">${o.label}</button>`)}</div>` : q.answer ? h`<p>${q.answer}${q.source ? ', from ' + q.source : ''}</p>` : ''}</div></div>`)}</div>` : ''}
  ${e.writing ? h`<p class="busy">Writing it in your style</p>` : h`<div class="draft" contenteditable="plaintext-only" role="textbox" aria-multiline="true" aria-label="Your reply">${rich(e)}</div>
  ${can ? h`<div class="tones">${d ? [['short', 'Shorter'], ['formal', 'More formal'], ['casual', 'More casual']].map(([k, l]) => h`<button class="btn sm" data-tone="${k}" aria-pressed="${T === k}">${l}</button>`) : ''}<button class="btn sm" data-tone="${d ? 'again' : 'base'}">${d ? 'Regenerate' : 'Write it for me'}</button></div>` : ''}`}
  ${d?.voice ? h`<p class="voice">${d.voice}</p>` : ''}</div>
  <div class="sf"><button class="btn pri" data-do="send" ${w || empty || e.writing ? new Raw('disabled') : ''}>${w ? 'Pick an answer to send' : f ? 'Send follow-up' : 'Send reply'}<kbd>Ctrl ↵</kbd></button><button class="btn" data-act="done" data-tid="${e.tid}">${f ? 'Stop waiting' : 'Done, no reply'}</button></div></div>`;
}
const mrow = (m, mv) => h`<div class="m ${m.unread ? 'new' : ''}"><button class="open" data-${m.mine ? 'mine' : 'mail'}="${m.mine || m.tid}">${av(m.who, m.org, 's')}<span class="w">${m.who}</span><span class="t"><b>${m.subj}</b>&ensp;${m.line}</span></button><span class="r">${m.note ? h`<span class="note2">${/^\d{4}/.test(m.note) ? `Back in Inbox ${D(parse(m.note).d, { day: 'numeric', month: 'short' })}` : m.note}</span>` : ''}${m.att ? ic('clip') : ''}${m.ts ? ago(m.ts) : ''}${mv ? h`<button class="btn sm" data-move="${m.tid}" aria-expanded="${S.menu === m.tid}">Move</button>` : ''}</span>${S.menu === m.tid && mv ? h`<div class="menu">${X.cats.filter(c => c !== m.cat).map(c => h`<button data-to="${c}">${c}</button>`)}</div>` : ''}</div>`;
const page = (t, s, l, none) => h`<div class="wrap" style="max-width:1120px"><div class="head"><h1>${t}</h1><p class="lede">${s}</p></div><div class="list">${l.length ? l : h`<p class="lede" style="padding:0 16px">${none}</p>`}</div></div>`;
const inCat = c => c === 'Action required' ? X.inbox.map(e => ({ ...e, line: e.ask })) : X.mail.filter(m => m.cat === c && !m.needs);
function categories() {
  const C = ['Action required', ...X.cats], l = inCat(S.cat), L = X.learned.filter(x => x.kind === 'cat' && x.to === S.cat);
  return h`<div class="cats"><div class="cl"><h1>Categories</h1>${C.map(c => { const m = inCat(c); return h`<button data-cat="${c}" aria-pressed="${c === S.cat}"><b>${c}</b><i>${m.length || ''}</i><small>${m[0] ? `${m[0].who}, ${m[0].subj}` : 'Empty'}</small></button>`; })}</div>
  <div class="cr"><h2>${S.cat}</h2><div class="list" style="margin-top:12px">${l.length ? l.map(m => mrow(m, S.cat !== 'Action required')) : h`<p class="lede" style="padding:0 16px">Nothing here right now</p>`}</div>
  <div class="learn"><h3>Learned from you</h3>${L.length ? h`<ul>${L.map(learned)}</ul>` : h`<p class="lede">Move an email to another category and CatMail remembers it for next time</p>`}</div></div></div>`;
}
const learned = x => h`<li>${{ cat: `Emails like “${x.subject}” from ${x.name} go to ${x.to}`, notme: `Emails like “${x.subject}” from ${x.name} don’t need you`, needs: `Emails like “${x.subject}” from ${x.name} need you`, less: `Emails like “${x.subject}” from ${x.name} are less urgent` }[x.kind]}<button class="btn sm" data-forget="${x.id}">Forget</button></li>`;
function followups() {
  const from = day0() - 8 * 864e5, col = ts => Math.max(0, Math.min(13, Math.round((day0(new Date(ts)) - from) / 864e5))), x = ts => ((col(ts) + .5) / 14 * 100) + '%', now = Date.now();
  const days = h`<div class="days">${Array.from({ length: 14 }, (_, i) => { const d = new Date(from + i * 864e5 + 432e5); return i === 8 ? h`<b>${d.getDate()}</b>` : h`<span>${d.getDate()}</span>`; })}</div>`;
  const line = (e, id, sum, t) => h`<button class="fu" data-fu="${id}" aria-pressed="${LIVE() && S.fsel === id}"><span><span class="from"><b>${e.who}</b></span><span class="ask">${e.ask || e.what}</span><span class="sum">${sum}</span></span><span class="track">${t}</span></button>`;
  const near = s => { const g = gap(parse(s).d); return g === 0 ? 'today' : g === 1 ? 'tomorrow' : D(parse(s).d, { weekday: 'short', day: 'numeric' }); }, F = X.follow, P = X.promises, sel = cur();
  return h`<div class="wrap"><div class="head"><h1>Follow-ups</h1><p class="lede">${F.length || P.length ? `${F.length} ${F.length === 1 ? 'person owes' : 'people owe'} you a reply, and you owe ${P.length} ${P.length === 1 ? 'thing' : 'things'}` : 'Nobody owes you a reply, and you have no promises due'}</p></div>
  ${F.length ? h`<div class="axis"><h2>Waiting on them</h2>${days}</div>${F.map(e => { const n = -gap(e.ts), N = e.nudge && parse(e.nudge).d; return line(e, e.tid, `You asked ${n === 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'}`, h`<span class="span" style="left:${x(e.ts)};width:${(8 - col(e.ts)) / 14 * 100}%"></span><span class="pt" style="left:${x(e.ts)}"></span>${N ? h`<span class="pt nudge" style="left:${x(Math.max(N, now))}"></span><span class="lab" style="left:${x(Math.max(N, now))}">Nudge ${N < now ? 'today' : near(e.nudge)}</span>` : ''}`); })}` : ''}
  ${P.length ? h`<div class="axis" style="padding-top:40px"><h2>You promised</h2>${days}</div>${P.map(e => { const d = parse(e.due).d; return line(e, e.pid, `Promised on ${D(e.ts, { weekday: 'long', day: 'numeric', month: 'short' })}`, h`<span class="pt due" style="left:${x(d)}"></span><span class="lab" style="left:${x(d)}">${gap(d) < 0 ? 'Was due ' : ''}${near(e.due)}</span>`); })}` : ''}
  ${F.length || P.length ? h`<div class="key"><span><i class="pt"></i>You wrote</span><span><i class="pt nudge"></i>Best day to follow up</span><span><i class="pt due"></i>Your deadline</span></div>` : ''}
  ${!LIVE() && sel ? h`<div class="inlinepane" style="padding:32px 16px 0">${sheet(sel)}</div>` : ''}</div>`;
}
const drafts = () => [...X.mine.map(m => ({ mine: m.id, who: m.to || 'No one yet', subj: m.subject || '(no subject)', line: flat(m.text).slice(0, 140), ts: m.ts, note: m.unsent ? 'Not sent' : '' })), ...X.inbox.filter(e => e.draft).map(e => ({ ...e, unread: false, subj: 'Re: ' + e.subj.replace(/^re:\s*/i, ''), line: flat(plain(e)), note: null })), ...X.follow.filter(e => e.draft).map(e => ({ ...e, subj: 'Follow-up', line: flat(plain(e)), note: null, fu: 1 }))];
const VIEWS = {
  inbox, categories, followups, settings, news,
  all: () => page('All mail', `${X.mail.length} conversations, newest first`, X.mail.map(m => mrow(m)), 'No mail yet'),
  sent: () => page('Sent', 'Nothing here was sent without you pressing Send', X.sent.map(m => mrow(m)), 'Nothing sent yet'),
  drafts: () => page('Drafts', 'Written for you and waiting. None of these send on their own', drafts().map(m => mrow(m)), 'No drafts right now'),
  archive: () => page('Archive', 'Out of the way, still searchable', X.archive.map(m => mrow(m)), 'Nothing archived yet'),
};

// ---- the free AI
const gb = n => (n / 1e9).toFixed(1).replace(/\.0$/, '') + ' GB', FIT = { fast: 'Fast on this computer', ok: 'Runs well here', slow: 'Slow on this computer', no: 'Too big for this computer' };
const local = () => X.ai.local, chosenModel = () => { const L = local(); return L.models.find(m => m.id === S.model && m.fit !== 'no') || L.models.find(m => m.id === L.best); };
const pcLine = () => { const p = local().specs; return p ? `This computer has ${p.ram} GB of memory, ${p.vram ? `a ${p.gpu} with ${p.vram} GB` : 'no separate graphics card'}${p.cpu ? ` and an ${p.cpu}`.replace(/ an (?![AEIOUaeiou])/, ' a ') : ''}` : 'Checking this computer'; };
// The numbers are filled in by progress(), so a running download never redraws the page under the mouse.
const bar = () => { const j = local().job, m = j && local().models.find(x => x.id === j.id); return j ? h`<div class="get"><div><b>Getting ${m.name}</b><span data-prog></span></div><div class="track2"><i data-bar></i></div><button class="btn sm" data-do="aistop">Stop</button></div>` : ''; };
function progress() { const j = X?.ai.local.job; if (!j) return; const p = Math.min(100, j.done / j.total * 100); for (const e of document.querySelectorAll('[data-prog]')) e.textContent = j.phase === 'check' ? 'Checking it arrived safely' : `${gb(j.done)} of ${gb(j.total)}${j.eta ? `, ${j.eta}` : ''}`; for (const e of document.querySelectorAll('[data-bar]')) e.style.width = p + '%'; }
function models(first) {
  const L = local(), pick = chosenModel(), using = !first && X.settings.brain === 'local' && X.settings.localModel, no = L.specs && !L.specs.ok;
  if (no) return h`<p class="lede">The free AI needs a 64-bit Windows computer, so it can’t run here</p>`;
  return h`<p class="lede">${pcLine()}</p>
  <div class="choice models">${L.models.map(m => h`<label class="${m.fit === 'no' ? 'off' : ''}"><input type="radio" name="local" value="${m.id}" ${pick?.id === m.id ? new Raw('checked') : ''} ${m.fit === 'no' ? new Raw('disabled') : ''}><span><b>${m.name}</b>${m.id === L.best ? h`<em>Best for this computer</em>` : ''}<small>${m.note}. ${FIT[m.fit]}</small></span><small>${using === m.id && m.here ? 'In use' : m.here ? 'Downloaded' : gb(m.size)}</small></label>`)}</div>
  ${L.error ? h`<p class="err" role="alert">${L.error}</p>` : ''}
  ${L.job ? bar() : pick ? h`<div class="pair">${using === pick.id && pick.here ? '' : h`<button class="btn pri" data-do="aiget">${pick.here ? `Use ${pick.name}` : pick.part ? 'Continue download' : `Download ${pick.name}`}</button>`}${first ? h`<button class="btn" data-do="ailater">Not now</button>` : pick.here ? h`<button class="btn" data-do="aidrop">${S.dropAsk === pick.id ? 'Press again to remove' : `Remove, frees ${gb(pick.size)}`}</button>` : ''}</div>` : L.specs ? h`<p class="lede">None of these fit on this computer. CatMail still works for reading and sending</p>${first ? h`<button class="btn" data-do="ailater">Continue</button>` : ''}` : ''}`;
}
const chooseAi = () => h`<div class="hello pickai"><h1>Pick the AI for this computer</h1><p>It sorts your mail and writes drafts. It runs right here, so it’s free and your emails stay on this computer.</p>${models(true)}</div>`;

// Without an email account there is no sidebar to go back with.
const home = () => box() ? '' : h`<div class="bar"><button class="btn sm" data-view="inbox">${ic('back')}Back</button></div>`;

// ---- updates
const upSay = j => j.phase === 'download' ? `${(j.done / 1e6).toFixed(0)} of ${(j.total / 1e6).toFixed(0)} MB` : j.phase === 'unpack' ? 'Unpacking' : 'Restarting CatMail';
const upBar = () => { const u = UP(); return h`<div class="get"><div><b>Updating to ${u.available}</b><span data-upsay></span></div><div class="track2"><i data-upbar></i></div></div><p class="lede" style="margin-top:12px">CatMail closes for a moment and comes back by itself. Your mail and settings stay as they are</p>`; };
function updater() {
  const u = UP(), when = u.checked ? `, checked ${gap(u.checked) === 0 ? 'today' : D(u.checked, { day: 'numeric', month: 'long' })}` : '';
  if (u.source) return h`<p class="lede">This copy runs from its project folder, so it doesn’t replace itself. Copies downloaded from the website do${u.available ? `, and they can now get ${u.available}` : ''}</p>`;
  if (u.job) return upBar();
  return h`${u.error ? h`<p class="err" role="alert">${u.error}</p>` : ''}${u.available ? h`<div class="line"><span>CatMail ${u.available} is ready, ${(u.size / 1e6).toFixed(0)} MB</span><button class="btn pri" data-do="upget">Update CatMail</button></div>` : h`<div class="line"><span>${u.checked ? 'You have the newest version' : 'Not checked yet'}${when}</span><button class="btn" data-do="upcheck">Check for updates</button></div>`}`;
}
function news() { return h`<div class="wrap set"><div class="head">${home()}<h1>What’s new</h1><p class="lede">You have CatMail ${UP().version}</p></div>
  ${canUpdate() || UP().job ? h`<section>${updater()}</section>` : ''}
  ${UP().news.map(n => h`<section><h2>CatMail ${n.version}${n.isNew ? h`<em class="tag">New</em>` : n.here ? h`<em class="tag">You have this</em>` : ''}</h2><p>${n.date ? D(n.date + 'T12:00', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}</p>${n.points.length ? h`<ul class="facts2">${n.points.map(x => h`<li>${x}</li>`)}</ul>` : ''}</section>`)}
  ${UP().news.length ? '' : h`<section><p class="lede">Nothing here yet</p></section>`}</div>`; }
function upProgress() { const j = X?.update.job; if (!j) return; for (const e of document.querySelectorAll('[data-upsay]')) e.textContent = upSay(j); for (const e of document.querySelectorAll('[data-upbar]')) e.style.width = (j.phase === 'download' ? Math.min(100, j.done / j.total * 100) : 100) + '%'; if (j.phase === 'restart') comeBack(); }
// The program closes and a new one takes its place. This window waits for it, then loads the new version.
async function comeBack() {
  if (S.gone) return; S.gone = 1; let away = false; const was = X.update.version;
  for (const end = Date.now() + 240000; Date.now() < end;) { await new Promise(k => setTimeout(k, 400)); const r = await fetch('/api/state', { signal: AbortSignal.timeout(5000) }).then(r => r.ok ? r.json() : null).catch(() => null); if (!r) away = true; else if (away || r.update.version !== was) return location.reload(); }
  S.gone = 0; toast('CatMail didn’t come back. Close this window and open it again', null, 60000);
}

function settings() {
  const s = X.settings, a = X.ai, st = X.style;
  return h`<div class="wrap set"><div class="head">${home()}<h1>Settings</h1></div>
  <section id="profile"><h2>Profile</h2><p>Your picture shows in CatMail only. Your name goes on the emails you send</p>
    <div class="line">${av(myName(), 0, 'xl', myPic())}<div class="pair"><button class="btn" data-do="picture">Change picture</button>${s.picture ? h`<button class="btn" data-do="nopicture">Remove</button>` : ''}</div><input type="file" id="pic" accept="image/png,image/jpeg,image/webp" hidden></div>
    <div class="line" style="margin-top:12px"><span>Name</span><input class="in w" id="name" aria-label="Name" value="${s.name}" placeholder="${box()?.name || 'Your name'}"></div></section>
  <section id="accounts"><h2>Email accounts</h2><p>${X.accounts.length ? 'Pick which one CatMail shows. Disconnecting removes its mail from this computer and leaves your mailbox alone' : 'No email is connected yet'}</p>
    ${X.accounts.map(x => h`<div class="line"><div class="acct grow">${av(x.name, 0, '', x.picture)}<div><b>${x.email}</b><small class="${x.error ? 'bad' : ''}">${x.error ? 'Needs you to sign in again' : (x.type === 'google' ? 'Gmail' : 'Outlook') + (x.id === box()?.id ? ', showing now' : '')}</small></div></div>${x.error ? h`<button class="btn sm" data-reconnect="${x.id}">Sign in again</button>` : x.id !== box()?.id ? h`<button class="btn sm" data-switch="${x.id}">Use this one</button>` : ''}<button class="btn sm" data-cut="${x.id}">${S.cut === x.id ? 'Press again to disconnect' : 'Disconnect'}</button></div>`)}
    <div class="pair" style="margin-top:12px"><button class="btn" data-connect="google">Add Gmail</button><button class="btn" data-connect="microsoft">Add Outlook</button></div></section>
  <section id="appearance"><h2>Appearance</h2><div class="line"><span>Auto follows your computer’s setting</span>${themes()}</div></section>
  <section id="updates"><h2>Updates</h2><p>You have CatMail ${UP().version}. New versions come from CatMail’s page on GitHub</p>
    ${updater()}
    ${UP().source ? '' : h`<div class="line"><span>Check once a day</span><div class="seg" role="group" aria-label="Check for updates once a day">${[['1', 'On'], ['', 'Off']].map(([k, l]) => h`<button data-auto="${k}" aria-pressed="${UP().auto === !!k}">${l}</button>`)}</div></div>`}
    <div class="pair" style="margin-top:12px"><button class="btn" data-view="news">What’s new</button></div></section>
  <section id="ai"><h2>AI</h2><p>${s.brain === 'claude' ? 'Claude sorts your mail and writes drafts right now, and it costs money. Pick a free one to stop paying' : 'Runs on this computer, so it’s free and your emails stay here. The bigger ones write better and need a stronger computer'}</p>
    ${models()}</section>
  <section id="claude"><details ${s.brain === 'claude' ? new Raw('open') : ''}><summary>Use Claude instead, paid</summary><p class="lede" style="margin:8px 0">Better drafts and faster, but you pay Anthropic for what you use, and email text is sent to them. Nothing here is needed to use CatMail</p>
    ${a.source === 'key' ? h`<div class="line"><span>Connected with your API key</span><button class="btn" data-do="nokey">Remove key and go free</button></div>` : h`<div class="line"><span>Get a key at <a class="link" href="https://platform.claude.com/keys/api-keys" target="_blank" rel="noopener noreferrer">platform.claude.com</a></span></div><div class="line"><input class="in" id="key" type="password" autocomplete="off" spellcheck="false" aria-label="Claude API key" placeholder="sk-ant-"><button class="btn" data-do="key">Connect</button></div>`}
    ${a.source === 'key' ? h`<p class="lede" style="margin:16px 0 8px">Model</p><div class="choice">${a.models.map(m => h`<label><input type="radio" name="model" value="${m.id}" ${s.model === m.id ? new Raw('checked') : ''}>${m.name}<small>${m.note}</small></label>`)}</div>
    <div class="line" style="margin-top:16px"><span>Stop for the day after spending, in dollars</span><input class="in num" id="limit" type="number" min="0" max="500" step="0.5" aria-label="Daily limit in dollars" value="${s.dailyLimit}"></div>
    <div class="line"><span>Spent so far, estimated</span>$${a.spent.toFixed(2)} today, $${a.month.toFixed(2)} this month</div>` : ''}</details></section>
  <section id="style"><h2>Your writing style</h2><p>Learned from emails you’ve sent, and used for every draft</p>
    ${st?.summary?.length ? h`<ul class="facts2">${st.summary.map(x => h`<li>${x}</li>`)}</ul>` : h`<p class="lede">Not learned yet</p>`}
    ${box() && box().type !== 'sample' ? h`<p class="lede" style="margin:16px 0 8px">Anything drafts should always do or avoid</p><textarea class="in" id="notes" rows="3" aria-label="Notes for drafts" placeholder="Never use exclamation marks">${st?.notes || ''}</textarea><div class="pair" style="margin-top:12px"><button class="btn" data-do="relearn">Learn again</button></div>` : ''}</section>
  ${X.learned?.length ? h`<section id="learned"><h2>Corrections</h2><p>What CatMail picked up when you moved or dismissed something</p><div class="learn" style="margin:0;padding:0;border:0"><ul>${X.learned.map(learned)}</ul></div></section>` : ''}
  <section id="privacy"><h2>Privacy</h2><ul class="facts2"><li>Your mail is stored encrypted on this computer, and only your Windows account can open it</li><li>${s.brain === 'claude' ? 'CatMail has no servers. It talks to your email provider and to Anthropic' : 'CatMail has no servers. Your mail goes between this computer and your email provider and nowhere else, and the AI works without the internet'}</li><li>Nothing sends until you press Send, and you get 8 seconds to undo</li>${UP().auto ? h`<li>Once a day CatMail asks GitHub if there is a new version. GitHub sees that request and nothing about you or your mail</li>` : ''}<li>Pictures in emails stay blocked until you ask for them</li></ul></section></div>`;
}
const hello = () => h`<div class="hello"><h1>See only the emails that need you</h1><p>CatMail reads your inbox, puts what matters in order and drafts replies that sound like you. You press Send.</p><div class="pair"><button class="btn pri" data-connect="google">Connect Gmail</button><button class="btn" data-connect="microsoft">Connect Outlook</button></div><p class="fine"><button class="link" data-do="sample">Look around with sample emails</button></p>${local().job ? h`<div style="margin-top:40px">${bar()}</div>` : ''}</div>`;
function connect() {
  const g = S.connect === 'google';
  return h`<div class="wrap set"><div class="head"><div class="bar"><button class="btn sm" data-do="unconnect">${ic('back')}Back</button></div><h1>Connect ${g ? 'Gmail' : 'Outlook'}</h1><p class="lede">${g ? 'You only do this once. It takes a couple of minutes, because Google wants you to create your own key for reading your mail' : 'You only do this once. Microsoft asks for a free Azure account first, so this takes longer than Gmail'}</p></div>
  <ol class="steps">${g ? h`
    <li><h2>Open Google’s setup page</h2><p>Sign in with the Gmail address you want to use here. The page is already set to personal use on a desktop app.</p><a class="btn" target="_blank" rel="noopener noreferrer" href="https://console.cloud.google.com/auth/overview/personal?apis=ws&clientType=desktop">Open Google setup</a></li>
    <li><h2>Create the key</h2><p>Choose <b>Create a new project</b>, name the client CatMail, accept the policy and press <b>Continue</b>. Google then shows a client ID and a client secret.</p></li>
    <li><h2>Paste both here</h2><input class="in" id="cid" aria-label="Client ID" placeholder="Client ID, ends in .apps.googleusercontent.com" autocomplete="off" spellcheck="false"><input class="in" id="csec" type="password" aria-label="Client secret" placeholder="Client secret" autocomplete="off" spellcheck="false"></li>
    <li><h2>Sign in</h2><p>Use the same Google account and tick every box, or CatMail can’t read or send your mail.</p><button class="btn pri" data-do="signin">Sign in with Google</button></li>` : h`
    <li><h2>Open Microsoft’s app page</h2><p>Sign in with a Microsoft account. If it says you need a directory, create a free Azure account first.</p><a class="btn" target="_blank" rel="noopener noreferrer" href="https://entra.microsoft.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">Open Microsoft setup</a></li>
    <li><h2>Register CatMail</h2><p>Press <b>New registration</b> and name it CatMail. For supported account types pick <b>Any Entra ID Tenant + Personal Microsoft accounts</b>, then press <b>Register</b>.</p></li>
    <li><h2>Add the return address</h2><p>Open <b>Authentication</b>, add a redirect URI, pick <b>Mobile and desktop applications</b> and paste <code>http://localhost/oauth/callback</code></p></li>
    <li><h2>Paste the Application (client) ID</h2><p>It’s on the Overview page.</p><input class="in" id="cid" aria-label="Application (client) ID" placeholder="00000000-0000-0000-0000-000000000000" autocomplete="off" spellcheck="false"></li>
    <li><h2>Sign in</h2><button class="btn pri" data-do="signin">Sign in with Microsoft</button></li>`}</ol>
  <section><p class="lede">${g ? 'A school or work Google account may block this. If it does, only their IT team can allow it.' : 'A school or work account may need approval from its IT team.'}</p></section></div>`;
}
const find = () => h`<div class="over" data-close="find"><div class="box" role="dialog" aria-label="Search"><label>${ic('search')}<input id="q" placeholder="Describe the email" aria-label="Search" autocomplete="off" value="${S.find.q}"><kbd>Esc</kbd></label><div class="res" id="res"></div></div></div>`;
function results() {
  const f = S.find, el = $('#res'); if (!el) return;
  el.innerHTML = put(!f.q.trim() ? h`<p>Try asking for</p>${['Emails from my landlord', 'Unpaid invoices', 'The email about my university application', 'Emails I haven’t replied to'].map(s => h`<button class="sug" data-ask="${s}">${s}</button>`)}` : h`${f.busy ? h`<p>Looking</p>` : f.err ? h`<p class="err">${f.err}</p>` : f.says ? h`<p>Looking for <b>${f.says}</b></p>` : X.ai.source && box().type !== 'sample' ? h`<p>Press Enter to search by meaning</p>` : ''}${f.rows?.length ? f.rows.map(m => mrow(m)) : f.busy ? '' : h`<p>Nothing matches. Try a name or a company</p>`}`);
}
const writer = () => { const w = S.write; return h`<div class="over" data-close="write"><div class="write" role="dialog" aria-label="New email"><div class="sh"><h2>New email</h2><button class="ib" data-do="shut" aria-label="Save and close">${ic('close')}</button></div><div class="f"><label for="w-to">To</label><input id="w-to" value="${w.to || ''}" autocomplete="off"></div><div class="f"><label for="w-cc">Cc</label><input id="w-cc" value="${w.cc || ''}" autocomplete="off"></div><div class="f"><label for="w-sub">Subject</label><input id="w-sub" value="${w.subject || ''}" autocomplete="off"></div><textarea id="w-text" aria-label="Email">${w.text || ''}</textarea><div class="sf"><button class="btn pri" data-do="post">Send<kbd>Ctrl ↵</kbd></button>${w.id ? h`<button class="btn" data-do="drop">Delete draft</button>` : ''}</div></div></div>`; };

// ---- painting: only touches a region when its content changed, and never while someone is typing in it
const last = new WeakMap(); let owed = false;
const typing = el => { const a = document.activeElement; return a && a !== el && el.contains(a) && (a.isContentEditable || (/^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(radio|checkbox)$/.test(a.type))); };
function paint(el, html, keep) {
  const s = put(html); if (last.get(el) === s) return; if (keep && typing(el)) { owed = true; return; }
  const y = el.scrollTop, inner = $('.sb', el)?.scrollTop, f = keep && el.contains(document.activeElement) && document.activeElement !== el ? focusKey(document.activeElement) : null;
  el.innerHTML = s; last.set(el, s);
  if (keep) { el.scrollTop = y; if (inner && $('.sb', el)) $('.sb', el).scrollTop = inner; if (f) $(f, el)?.focus({ preventScroll: true }); } else { el.scrollTop = 0; el.firstElementChild?.classList.add('enter'); }
}
const focusKey = a => { if (a.id) return '#' + CSS.escape(a.id); const k = Object.entries(a.dataset); return k.length ? a.tagName + k.map(([n, v]) => `[data-${n.replace(/[A-Z]/g, c => '-' + c.toLowerCase())}="${CSS.escape(v)}"]`).join('') : null; };
document.addEventListener('focusout', () => setTimeout(() => { if (owed && X) { owed = false; render(true); } }));
function theme() { const t = X?.settings.theme || 'system'; document.documentElement.dataset.theme = t === 'system' ? (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light') : t; }
matchMedia('(prefers-color-scheme:dark)').addEventListener('change', theme);
function render(keep) {
  if (!X) return; theme();
  const b = box();
  if (b) { const l = X.inbox; if (!l.some(e => e.tid === S.sel)) S.sel = (l[S.at || 0] || l.at(-1))?.tid; S.at = Math.max(0, l.findIndex(e => e.tid === S.sel)); const f = fus(); if (!f.some(e => (e.pid || e.tid) === S.fsel)) S.fsel = f[0]?.pid || f[0]?.tid || null; }
  const setup = S.connect, bare = !b && !['settings', 'news'].includes(S.view) && !setup, e = b && !setup ? cur() : null;
  const has = !!b && !setup && LIVE() && (S.open ? !!e : (S.view === 'inbox' || S.view === 'followups') && !!e);
  app.className = ['app', bare || !b ? 'bare' : '', b && slim() ? 'slim' : '', !LIVE() ? 'solo' : has ? '' : 'wide'].filter(Boolean).join(' ');
  paint($('#top'), topbar(), true); if (b) paint($('#side'), side(), true);
  paint(main, setup ? connect() : S.view === 'settings' ? settings() : S.view === 'news' ? news() : !b ? (!X.settings.asked && !X.ai.source ? chooseAi() : hello()) : S.open ? convo() : VIEWS[S.view](), keep);
  paint(pane, has ? sheet(e) : '', true);
  const over = S.pop ? popup() : S.find ? find() : S.write ? writer() : ''; paint(layer, over, !!over); if (S.find && !S.pop && !$('#res')?.firstChild) results();
  progress(); upProgress();
  document.title = b && X.inbox.length ? `CatMail, ${X.inbox.length} need you` : 'CatMail';
}
const show = view => { S.view = view; S.open = S.th = S.menu = S.connect = S.cut = null; S.pop = false; if (innerWidth <= 820) S.wide = false; render(); };
async function openMail(tid) { S.open = tid; S.th = null; S.pop = false; S.find = S.menu = null; render(); S.th = await api('thread?tid=' + encodeURIComponent(tid)).catch(e => { S.open = null; toast(e.message); return null; }); render(); }

let tt;
function toast(msg, undo, ms = 6000) {
  const t = $('#toast'); t.innerHTML = put(h`<span>${msg}</span>${undo ? h`<button>Undo</button>` : ''}`); t.classList.add('on');
  if (undo) $('button', t).onclick = () => { t.classList.remove('on'); go(api('undo', { id: undo })); };
  clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), ms);
}
const SAY = { done: 'Marked as done', notme: 'Moved out of Inbox. CatMail will remember that', needs: 'Moved to Inbox. CatMail will remember that', less: 'Moved down. CatMail will remember that', archive: 'Archived', trash: 'Moved to the bin' };
async function act(type, tid, value, say) {
  const leave = ['done', 'notme', 'archive', 'trash'].includes(type); if (leave) { $(`[data-row="${CSS.escape(tid)}"]`)?.classList.add('out'); }
  const r = await api('act', { type, tid, value }).catch(e => { $(`[data-row="${CSS.escape(tid)}"]`)?.classList.remove('out'); throw e; });
  if (leave || type === 'less') S.open = S.th = null; toast(say || SAY[type], r.undo);
}
// Edits not yet saved win over whatever the server sends back in the meantime.
let saving, mineNow = null;
const save = e => { clearTimeout(saving); const d = mineNow = { tid: e.tid, text: e.draft.text, picks: e.draft.picks }; saving = setTimeout(() => go(api('draft/save', d).finally(() => { if (mineNow === d) mineNow = null; })), 400); };
const merge = () => { if (mineNow) for (const e of [...(X.inbox || []), ...(X.follow || []), S.th?.item]) if (e?.tid === mineNow.tid) e.draft = { questions: [], body: '', voice: '', tone: 'base', ...e.draft, text: mineNow.text, picks: mineNow.picks }; };
const unsave = () => { clearTimeout(saving); mineNow = null; };
async function send() {
  const e = cur(); if (!e || e.pid || e.writing || waits(e)) return; const text = plain(e).trim(); if (!text) return;
  unsave(); const r = await api('send', { tid: e.tid, text, all: !!S.all[e.tid] }); S.open = S.th = null;
  toast(r.sample ? 'This is a sample, so nothing was sent' : `Sending to ${e.toName || e.to}`, r.undo, 7800); document.activeElement?.blur();
}
const form = () => ({ id: S.write.id, to: $('#w-to').value, cc: $('#w-cc').value, subject: $('#w-sub').value, text: $('#w-text').value });
async function shut() { const w = form(); if (box().type !== 'sample' && (w.to || w.subject || w.text)) { await api('mine', w); toast('Saved in Drafts'); } S.write = null; last.delete(layer); layer.innerHTML = ''; render(true); }
async function post() { const w = form(), r = await api('send', { draftId: w.id, ...w }); S.write = null; layer.innerHTML = ''; last.delete(layer); render(true); toast(`Sending to ${w.to}`, r.undo, 7800); }
const setting = o => { Object.assign(X.settings, o); render(true); return go(api('settings', o)); };

const DO = {
  side() { if (innerWidth <= 820) { S.wide = !S.wide; render(true); } else setting({ side: slim() }); },
  menu() { S.pop = !S.pop; render(true); }, check() { go(api('check', {})); toast('Checking for new mail', null, 2000); },
  find() { S.find = { q: '', rows: null }; S.pop = false; render(true); results(); $('#q').focus(); },
  write() { S.write = {}; S.pop = false; render(true); $('#w-to').focus(); },
  back() { S.open = S.th = null; render(); }, send: () => go(send()), shut: () => go(shut()), post: () => go(post()),
  async drop() { const r = await api('mine/drop', { id: S.write.id }); S.write = null; layer.innerHTML = ''; last.delete(layer); toast('Draft deleted', r.undo); },
  sample() { S.view = 'inbox'; go(api('sample', {})); },
  add() { S.pop = false; show('settings'); $('#accounts')?.scrollIntoView(); }, unconnect() { S.connect = null; render(); },
  async signin() { const w = window.open('about:blank', '_blank'); try { const { url } = await api('connect', { type: S.connect, clientId: $('#cid').value, clientSecret: $('#csec')?.value }); w.location = url; S.known = X.accounts.length; toast('Finish signing in on the page that opened', null, 20000); } catch (e) { w?.close(); throw e; } },
  picture() { $('#pic').click(); }, nopicture() { setting({ picture: null }); },
  async key(b) { b.disabled = true; try { await api('key', { key: $('#key').value }); $('#key').value = ''; $('#key').blur(); toast('Claude is connected. It costs money from now on'); } finally { b.disabled = false; } },
  nokey() { go(api('key', { key: '' })); },
  aiget() { const m = chosenModel(); S.dropAsk = null; return api(m.here ? 'ai/use' : 'ai/get', { id: m.id }); }, ailater: () => api('ai/later', {}), aistop: () => api('ai/stop', {}),
  aidrop() { const m = chosenModel(); if (S.dropAsk !== m.id) { S.dropAsk = m.id; return render(true); } S.dropAsk = null; return api('ai/drop', { id: m.id }); },
  async upcheck(b) { b.disabled = true; b.textContent = 'Checking'; try { await api('update/check', {}); await pull(); if (!UP().available) toast('You have the newest version'); } finally { last.delete(main); render(true); } }, upget: () => api('update/get', {}),
  async relearn(b) { b.disabled = true; b.textContent = 'Reading your sent mail'; try { await api('style', {}); toast('Style updated'); } finally { last.delete(main); render(true); } },
};
app.addEventListener('click', ev => {
  const shade = ev.target.dataset?.close; if (shade === 'find') { S.find = null; return render(true); } if (shade === 'write') return go(shut());
  if (S.pop && !ev.target.closest('.pop,.face')) { S.pop = false; render(true); }
  const b = ev.target.closest('button'); if (!b) { if (S.menu) { S.menu = null; render(true); } return; }
  const d = b.dataset, e = X && box() ? cur() : null;
  if (d.do) return void go(Promise.resolve(DO[d.do](b)));
  if (d.view) { show(d.view); if (d.at) $('#' + d.at)?.scrollIntoView(); return; }
  if (d.act) return void go(act(d.act, d.tid));
  if (d.row) { if (!LIVE() || S.sel === d.row) return void openMail(d.row); S.sel = d.row; return render(true); }
  if (d.mail) return void openMail(d.mail);
  if (d.mine) { const m = X.mine.find(x => x.id === d.mine); if (m) { S.write = { ...m }; render(true); $('#w-text').focus(); } return; }
  if (d.fu) { S.fsel = d.fu; render(true); if (!LIVE()) $('.inlinepane')?.scrollIntoView({ block: 'nearest' }); return; }
  if (d.pick != null) { e.draft.picks = { ...e.draft.picks, [d.q]: +d.pick }; save(e); return render(true); }
  if (d.tone) { const tone = d.tone !== 'again' && e.draft?.tone === d.tone ? 'base' : d.tone; unsave(); if (box().type !== 'sample') { e.writing = true; render(true); } return void go(api('draft', { tid: e.tid, tone }).catch(x => { e.writing = false; render(true); throw x; })); }
  if (d.reply) { S.reply[d.reply] = 1; return render(true); }
  if (d.kept) return void go(api('act', { type: 'kept', tid: d.kept }).then(r => toast('Marked as done', r.undo)));
  if (d.cat) { S.cat = d.cat; S.menu = null; return render(true); }
  if (d.move) { S.menu = S.menu === d.move ? null : d.move; return render(true); }
  if (d.to) { const tid = S.menu, m = X.mail.find(x => x.tid === tid); S.menu = null; return void go(act('move', tid, d.to, `Moved to ${d.to}. Similar emails from ${m?.who || 'them'} will go there too`)); }
  if (d.forget) return void go(api('act', { type: 'forget', tid: d.forget }).then(r => toast('Forgotten', r.undo)));
  if (d.switch) { S.view = 'inbox'; S.open = S.th = S.sel = null; S.pop = false; return void go(api('switch', { id: d.switch })); }
  if (d.connect) { S.connect = d.connect; S.pop = false; return render(); }
  if (d.reconnect) { const w = window.open('about:blank', '_blank'); return void go(api('connect', { type: X.accounts.find(a => a.id === d.reconnect).type, reconnect: d.reconnect }).then(r => { w.location = r.url; })); }
  if (d.cut) { if (S.cut !== d.cut) { S.cut = d.cut; return render(true); } S.cut = null; return void go(api('disconnect', { id: d.cut }).then(() => toast('Disconnected'))); }
  if (d.auto != null) { UP().auto = !!d.auto; return void setting({ autoUpdate: !!d.auto }); }
  if (d.themeTo) return void setting({ theme: d.themeTo });
  if (d.orig) { S.orig[d.orig] = S.orig[d.orig] ? 0 : 1; return render(true); }
  if (d.pics) { S.orig[d.pics] = 2; return render(true); }
  if (d.ask) { $('#q').value = S.find.q = d.ask; return void look(true); }
});
let lt, seq = 0;
async function look(smart) {
  const f = S.find, n = ++seq; if (!f.q.trim()) return results(); f.busy = smart; f.err = null; results();
  try { const r = await api('search', { q: f.q, smart }); if (n === seq && S.find === f) Object.assign(f, r, { busy: false }); } catch (e) { if (n === seq) Object.assign(f, { busy: false, err: e.message }); } results();
}
app.addEventListener('input', ev => {
  const t = ev.target;
  if (t.id === 'q') { S.find.q = t.value; S.find.says = null; clearTimeout(lt); lt = setTimeout(() => look(false), 120); return; }
  if (t.classList.contains('draft')) { const e = cur(); e.draft ||= { questions: [], body: '', picks: {}, voice: '', tone: 'base' }; e.draft.text = unrich(t, e); save(e); const b = $('[data-do=send]', t.closest('.sheet')), w = waits(e); b.disabled = w || !flat(plain(e)); b.firstChild.nodeValue = w ? 'Pick an answer to send' : S.view === 'followups' && !S.open ? 'Send follow-up' : 'Send reply'; }
});
app.addEventListener('change', async ev => {
  const t = ev.target;
  if (t.dataset.all) S.all[t.dataset.all] = t.checked;
  else if (t.name === 'local') { S.model = t.value; S.dropAsk = null; render(true); }
  else if (t.name === 'model') setting({ model: t.value }); else if (t.id === 'name') setting({ name: t.value }); else if (t.id === 'limit') setting({ dailyLimit: Number(t.value) }); else if (t.id === 'notes') go(api('style', { notes: t.value }));
  else if (t.id === 'pic' && t.files[0]) {
    try { const b = await createImageBitmap(t.files[0]), n = Math.min(b.width, b.height), c = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }); c.getContext('2d').drawImage(b, (b.width - n) / 2, (b.height - n) / 2, n, n, 0, 0, 256, 256); setting({ picture: c.toDataURL('image/jpeg', .9) }); } catch { toast('That file isn’t a picture CatMail can read'); }
  }
});
document.addEventListener('keydown', ev => {
  const k = ev.key, mod = ev.ctrlKey || ev.metaKey, a = document.activeElement; if (!X) return;
  if (mod && k.toLowerCase() === 'k' && box()) { ev.preventDefault(); return S.write || DO.find(); }
  if (mod && k.toLowerCase() === 'b' && box()) { ev.preventDefault(); return DO.side(); }
  if (k === 'Escape') { if (S.pop || S.find) { S.pop = false; S.find = null; return render(true); } if (S.write) return void go(shut()); if (a.isContentEditable) return a.blur(); if (S.menu) { S.menu = null; return render(true); } if (S.open) return DO.back(); }
  if (k === 'Enter' && a.id === 'q') return void look(true);
  if (k === 'Enter' && a.id === 'key') return void go(DO.key($('[data-do=key]')));
  if (mod && k === 'Enter') { if (S.write) go(post()); else if (box() && !S.find && !S.connect) go(send()); return; }
  if (mod || ev.altKey || a.isContentEditable || /^(INPUT|TEXTAREA)$/.test(a.tagName) || S.pop || S.write || S.find) return;
  if (S.view === 'inbox' && !S.open && !S.connect && ['ArrowDown', 'ArrowUp', 'j', 'k'].includes(k) && X.inbox?.length) { ev.preventDefault(); const l = X.inbox, n = l[l.findIndex(e => e.tid === S.sel) + (k === 'ArrowDown' || k === 'j' ? 1 : -1)]; if (n) { S.sel = n.tid; render(true); const r = $(`[data-row="${CSS.escape(n.tid)}"]`); r?.focus({ preventScroll: true }); r?.scrollIntoView({ block: 'nearest' }); } }
  if (k === 'e' && box() && cur() && !cur().pid && (S.open || S.view === 'inbox')) go(act('done', cur().tid));
});
let w0; addEventListener('resize', () => { const n = `${LIVE()}${slim()}`; if (n !== w0) { w0 = n; render(true); } });
setInterval(() => { if (X && box()) render(true); }, 60000);

go(pull().then(() => {
  // The first look after an update shows what changed, or says that it didn't work.
  if (UP().updated) { show('news'); toast(`CatMail was updated to ${UP().updated}`); go(api('update/seen', {})); } else if (UP().error) toast(UP().error, null, 12000);
  const es = new EventSource('/api/events');
  es.onmessage = ev => { const m = JSON.parse(ev.data); if (m.job && X?.ai.local.job) { const j = X.ai.local.job, n = Date.now(); if (m.job.phase === 'download') { S.rate ||= { at: n, done: m.job.done }; const s = (n - S.rate.at) / 1000, v = (m.job.done - S.rate.done) / s; if (s > 4 && v > 0) { const left = (m.job.total - m.job.done) / v / 60; m.job.eta = left > 90 ? `about ${Math.round(left / 60)} hours left` : left > 1.5 ? `about ${Math.round(left)} minutes left` : 'nearly done'; } if (s > 30) S.rate = { at: n - 10000, done: m.job.done - v * 10 }; } Object.assign(j, { eta: null }, m.job); progress(); } if (m.up && X) { X.update.job = m.up; upProgress(); } if (m.aiReady) { S.rate = null; toast(`${m.aiReady} is ready`); } if (m.sent) toast(`Sent to ${m.sent}`, null, 3000); if (m.failed) toast(m.failed, null, 12000); if (m.changed) go(pull().then(() => { if (S.connect && S.known != null && X.accounts.length > S.known) { S.known = null; show('inbox'); toast(`${box().email} is connected`); } })); };
}));
