// Stand-ins for Google, Microsoft and Claude, so tests never touch a real account.
import http from 'node:http';
let kept = 0;
const b64 = s => Buffer.from(s).toString('base64url');
export async function mock() {
  const M = { hits: 0, sent: [], asked: [], mod: [], history: [], hid: 100, triage: null, draft: null, fail: {}, tokens: 0, graph: [], graphSent: [], graphDrafts: {} };
  M.mail = new Map();
  M.add = (id, tid, from, subject, text, { days = 0, labels = ['INBOX', 'UNREAD'], to = 'me@test.dev', headers = {}, html, file } = {}) => {
    const h = { From: from, To: to, Subject: subject, 'Message-ID': `<${id}@x>`, ...headers };
    const parts = [{ mimeType: html ? 'text/html' : 'text/plain', body: { data: b64(html || text) } }]; if (file) parts.push({ mimeType: 'application/pdf', filename: file, body: { attachmentId: 'att1', size: 5 } });
    M.mail.set(id, { id, threadId: tid, internalDate: String(Date.now() - days * 864e5 - 60000), labelIds: labels, snippet: (text || '').slice(0, 80), payload: { mimeType: 'multipart/mixed', headers: Object.entries(h).map(([name, value]) => ({ name, value })), parts } });
  };
  const s = http.createServer(async (q, r) => {
    let b = ''; for await (const c of q) b += c; const u = new URL(q.url, 'http://x'), p = u.pathname, J = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
    if (p === '/tracker.gif') M.hits++;
    for (const [k, v] of Object.entries(M.fail)) if (v.n > 0 && p.includes(k)) { v.n--; return J(v.body || { error: 'x' }, v.code); }
    if (p.startsWith('/u/')) { M.up = { ...M.up, seen: [...M.up?.seen || [], q.headers] }; if (p === '/u/releases') return J(M.up.list || []); r.writeHead(200); return r.end(M.up.zip); }
    if (p === '/g/token' || p === '/m/token') { M.tokens++; M.lastToken = Object.fromEntries(new URLSearchParams(b)); return J({ access_token: 'at' + M.tokens, refresh_token: 'rt', expires_in: 3600, scope: 'openid https://www.googleapis.com/auth/gmail.modify' }); }
    if (p.startsWith('/g/')) {
      if (!/^Bearer at/.test(q.headers.authorization || '')) return J({}, 401);
      if (p === '/g/userinfo') return J({ email: 'Me@test.dev', name: 'Test Person' });
      if (p === '/g/profile') return J({ historyId: String(M.hid) });
      if (p === '/g/messages') return J({ messages: [...M.mail.keys()].map(id => ({ id })) });
      if (p === '/g/history') return J({ history: M.history.splice(0), historyId: String(++M.hid) });
      if (M.quota && /^\/g\/messages\/[^/]+$/.test(p) && q.method === 'GET') { const now = Date.now(); M.reads = (M.reads || []).filter(x => now - x < M.quota.ms); if (M.reads.length >= M.quota.n) { M.refused = (M.refused || 0) + 1; return J({ error: { code: 403, message: "Quota exceeded for quota metric 'Total Query Cost'", errors: [{ reason: 'rateLimitExceeded' }] } }, 403); } M.reads.push(now); M.got = (M.got || 0) + 1; }
      if (p === '/g/messages/batchModify') { M.mod.push(JSON.parse(b)); return J({}); }
      if (p === '/g/messages/send') { M.sent.push({ ...JSON.parse(b), mime: Buffer.from(JSON.parse(b).raw, 'base64url').toString() }); return J({ id: 'x' }); }
      if (p.includes('/attachments/')) return J({ data: b64('%PDF-') });
      if (/\/(trash|untrash)$/.test(p)) { M.mod.push(p); return J({}); }
      const m = M.mail.get(p.split('/').at(-1)); return m ? J(m) : J({}, 404);
    }
    if (p.startsWith('/m/')) {
      if (p === '/m/me') return J({ displayName: 'Test Person', mail: 'me@out.dev' }); if (p.startsWith('/m/photo')) return J({}, 404);
      if (p.startsWith('/m/mailFolders/')) return J({ id: 'F-' + p.split('/')[3] });
      if (p === '/m/messages') { M.graphQuery = u.search; return J({ value: M.graph }); }
      if (p === '/m/sendMail') { M.graphSent.push(JSON.parse(b)); r.writeHead(202); return r.end(); }
      const [, , , id, verb] = p.split('/');
      if (verb === 'createReply') { M.graphDrafts.d1 = {}; return J({ id: 'd1' }); } if (verb === 'send') { M.graphSent.push(M.graphDrafts[id]); r.writeHead(202); return r.end(); }
      if (verb === 'move') { M.mod.push([id, JSON.parse(b).destinationId]); return J({}); } if (verb === 'attachments') return J({ value: [{ id: 'a1', name: 'a.pdf', size: 3, contentType: 'application/pdf', isInline: false }] });
      if (q.method === 'PATCH') { Object.assign(M.graphDrafts[id] ||= {}, JSON.parse(b)); return J({}); } return J({}, 404);
    }
    if (p === '/a/v1/models') return /bad/.test((q.headers['x-api-key'] || '') + (q.headers.authorization || '')) ? J({ type: 'error', error: { type: 'authentication_error', message: 'bad' } }, 401) : J({ data: [], has_more: false });
    if (p === '/a/v1/messages') {
      const body = JSON.parse(b), input = JSON.parse(body.messages[0].content), sys = body.system[0].text; M.asked.push({ body, input, beta: q.headers['anthropic-beta'] });
      const kind = /decide what it means/.test(sys) ? 'triage' : /emails the person sent/.test(sys) ? 'sent' : /Describe how they write/.test(sys) ? 'style' : /Turn the person/.test(sys) ? 'search' : 'draft'; M.asked.at(-1).kind = kind;
      const base = { needs: true, sure: true, level: 'important', kind: 'reply', cat: 'Social', ask: 'Do the thing', summary: 'A summary.', why: 'Someone asked', due: null, remind: null, facts: [] };
      const out = kind === 'triage' ? { items: input.emails.map(e => ({ id: e.id, ...base, ...(M.triage?.(e) || {}) })) } : kind === 'sent' ? { items: input.emails.map(e => ({ id: e.id, waiting: true, what: 'An answer', nudge: '2020-01-01', nudge_why: 'Long enough', promise: null, ...(M.sentScan?.(e) || {}) })) }
        : kind === 'style' ? { summary: ['Short'], guide: 'Short and plain' } : kind === 'search' ? (M.search || { says: 'bills', words: [['invoice', 'bill']], from: [], cat: null, after: null, before: null, unanswered: false, unread: false, sent: false, files: false })
        : M.draft?.(input) || { questions: input.task === 'follow-up' ? [] : [{ quote: 'Can you come', question: 'Can you come?', answer: null, source: null, options: [{ label: 'Yes', text: 'I can come.' }, { label: 'No', text: "I can't come." }] }], body: input.task === 'follow-up' ? 'Hi, any news?' : 'Hi,\n\n{{1}}\n\nT', voice: 'Short' };
      return J({ id: 'msg', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: JSON.stringify(out) }], stop_reason: M.stop || 'end_turn', stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 200 } });
    }
    J({}, 404);
  });
  await new Promise(k => s.listen(kept, '127.0.0.1', k)); kept = s.address().port; // the providers read this address once per process
  M.url = `http://127.0.0.1:${s.address().port}`; M.close = () => { s.closeAllConnections(); s.close(); }; return M;
}
