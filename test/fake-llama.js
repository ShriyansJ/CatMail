// Stands in for the free AI's helper program in tests. Same address, same checks, instant answers.
import http from 'node:http'; import { existsSync, writeFileSync } from 'node:fs';
const arg = n => process.argv[process.argv.indexOf(n) + 1], key = process.env.LLAMA_API_KEY; if (process.env.FAKE_LLAMA === 'broken') { console.error('no memory'); process.exit(1); }
http.createServer(async (q, r) => {
  let b = ''; for await (const c of q) b += c; const J = (o, c = 200) => { r.writeHead(c, { 'content-type': 'application/json' }); r.end(JSON.stringify(o)); };
  if (q.url === '/health') return J({ status: 'ok' }); if (!key || q.headers.authorization !== 'Bearer ' + key) return J({}, 401);
  const m = JSON.parse(b).messages, sys = m[0].content, u = m[1].content, asks = /EMAIL\n[\s\S]*\?/.test(u), say = o => J({ choices: [{ finish_reason: 'stop', message: { content: typeof o === 'string' ? o : JSON.stringify(o) } }], timings: {} });
  if (/crash/.test(u) && !existsSync(process.env.FAKE_CRASH)) { writeFileSync(process.env.FAKE_CRASH, ''); process.exit(3); }
  if (/garble/.test(u)) return say('{"why":');
  if (/^You sort email/.test(sys)) return say(asks ? { why: 'Ann asks you a question!', type: 'asks', sure: true, level: 'important', cat: 'Social', ask: 'Tell Ann if you can come.', summary: 'Ann wants to know.', due: null, facts: [] } : { why: 'Only news', type: 'news', cat: 'Newsletters' });
  if (/^The person sent/.test(sys)) return say({ type: 'asked', what: 'An answer from Bob' });
  if (/^These emails were/.test(sys)) return say({ summary: ['Short', 'Plain', 'Friendly'], guide: 'Short and plain.' });
  if (/^Turn a search/.test(sys)) return say({ says: 'bills', words: ['invoice', 'bill'], from: ['made@up.com'], cat: null, after: null, before: null, unanswered: false, unread: false, sent: false, files: false });
  if (/^The person wrote the last/.test(sys)) return say({ greeting: 'Hi Bob,', body: 'Any news?', sign_off: 'Test', voice: 'Short' });
  say({ greeting: 'Hi Ann,', opening: '', questions: [{ quote: 'Can you come?', question: 'Can you come?', proof: null, answer: null, options: [{ label: 'Yes', text: 'I can come' }, { label: 'No', text: "I can't come" }] }], closing: '', sign_off: 'Test', voice: 'Short' });
}).listen(Number(arg('--port')), arg('--host'));
