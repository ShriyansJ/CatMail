// Small helpers for reading and writing email.
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', pound: '£', euro: '€', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', bull: '•', middot: '·', zwnj: '', zwj: '', shy: '' };
export const unescapeHtml = s => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
});
export function htmlToText(html) {
  return tidy(unescapeHtml(html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(style|script|head|title|noscript)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<br\s*\/?>|<\/(tr|li|h\d)>/gi, '\n')
    .replace(/<\/?(p|div|table|blockquote|ul|ol|section|article)\b[^>]*>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' ')
    .replace(/<[^>]*>/g, '')));
}
export const tidy = s => s.replace(/\r\n?/g, '\n').replace(/[\u200b-\u200f\u2060\ufeff\u034f\u00ad]/g, '').replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// The part the sender actually wrote, without the quoted conversation under it.
export function ownText(text) {
  const lines = text.split('\n');
  let cut = lines.findIndex((l, i) =>
    /^On .{5,200}wrote:\s*$/i.test(l) || (/^On .{5,200}$/i.test(l) && /wrote:\s*$/i.test(lines[i + 1] || '')) ||
    /^-{2,}\s*(Original Message|Forwarded message)/i.test(l) || /^_{10,}$/.test(l) ||
    (/^From: .+/i.test(l) && /^(Sent|Date|To): /im.test(lines.slice(i + 1, i + 4).join('\n'))));
  if (cut < 1) cut = lines.length;
  const kept = lines.slice(0, cut).filter(l => !/^>/.test(l)).join('\n').trim();
  return kept || text;
}
export function parseAddress(s) {
  if (!s) return null;
  const m = s.match(/^\s*(?:"((?:[^"\\]|\\.)*)"|([^<]*?))\s*<([^<>\s]+@[^<>\s]+)>\s*$/);
  const email = (m ? m[3] : s.trim()).toLowerCase();
  if (!/^[^\s@<>]+@[^\s@<>]+$/.test(email)) return null;
  return { name: (m?.[1] ?? m?.[2] ?? '').replace(/\\(.)/g, '$1').trim() || email.split('@')[0], email };
}
export function parseAddresses(s) {
  if (!s) return [];
  const out = []; let cur = '', q = false;
  let p = ''; for (const c of s) { if (c === '"' && p !== '\\') q = !q; p = c; if (c === ',' && !q) { out.push(cur); cur = ''; } else cur += c; }
  return [...out, cur].map(parseAddress).filter(Boolean);
}
const clean = s => String(s || '').replace(/[\r\n]+/g, ' ').trim();
const word = s => /^[\x20-\x7e]*$/.test(s) ? s : (s.match(/[\s\S]{1,12}/gu) || []).map(p => `=?UTF-8?B?${Buffer.from(p).toString('base64')}?=`).join('\r\n ');
export const formatAddress = a => { const n = clean(a.name); return !n || n === a.email.split('@')[0] ? clean(a.email) : `${/^[\x20-\x7e]*$/.test(n) ? `"${n.replace(/(["\\])/g, '\\$1')}"` : word(n)} <${clean(a.email)}>`; };
export function buildMime({ from, to, cc, subject, text, inReplyTo, references }) {
  const h = [`From: ${formatAddress(from)}`, `To: ${to.map(formatAddress).join(', ')}`];
  if (cc?.length) h.push(`Cc: ${cc.map(formatAddress).join(', ')}`);
  h.push(`Subject: ${word(clean(subject))}`);
  if (inReplyTo) h.push(`In-Reply-To: ${clean(inReplyTo)}`, `References: ${clean([references, inReplyTo].filter(Boolean).join(' '))}`);
  h.push('MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64');
  const body = Buffer.from(text.replace(/\r?\n/g, '\r\n')).toString('base64').replace(/.{76}/g, '$&\r\n');
  return h.join('\r\n') + '\r\n\r\n' + body;
}
export const validEmail = s => /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;"]+$/.test(s);
export const reSubject = s => /^\s*re:/i.test(s) ? s : `Re: ${s}`;

// Requests with patience: waits when a provider says to slow down.
export class HttpError extends Error { constructor(status, body, url) { super(`${status} from ${new URL(url).host}: ${String(body).slice(0, 300)}`); this.status = status; this.body = body; } }
export async function call(url, opts = {}, tries = 4) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), ...opts });
    if (r.ok) return r;
    const body = await r.text();
    const slow = r.status === 429 || r.status >= 500 || (r.status === 403 && /rateLimitExceeded/i.test(body));
    // A send that failed on the server's side may still have gone out, so only reads are retried after a 5xx.
    if (!slow || i >= tries - 1 || (r.status >= 500 && opts.method && opts.method !== 'GET')) throw new HttpError(r.status, body, url);
    await new Promise(k => setTimeout(k, Math.min(30, Number(r.headers.get('retry-after')) || 2 ** i) * 1000));
  }
}
export async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); } }));
  return out;
}
