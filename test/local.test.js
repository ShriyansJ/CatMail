import test from 'node:test'; import assert from 'node:assert/strict'; import http from 'node:http'; import { createHash, randomBytes } from 'node:crypto'; import { mkdtempSync, rmSync, writeFileSync, mkdirSync, existsSync, readFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { advise, Local, CATALOG } from '../server/local.js'; import { Simple, build, calendar } from '../server/simple.js';
const G = 1e9, pc = (ram, vram = 0) => advise({ ram: ram * 1024 ** 3 * .98, vram: vram * 1024 ** 3 });
test('the suggestion follows the computer', () => {
  assert.equal(pc(4).best, null); assert.equal(pc(16).best, 'gemma-4-e4b'); assert.equal(pc(16).fits['gemma-4-26b'], 'no'); assert.equal(pc(16, 8).fits['gemma-4-e4b'], 'fast'); assert.equal(pc(16, 12).best, 'gemma-4-12b'); assert.equal(pc(32).best, 'gemma-4-26b'); assert.equal(pc(16, 24).best, 'gemma-4-26b');
  for (const r of [8, 16, 24, 32, 64]) for (const v of [0, 4, 6, 8, 12, 16, 24]) { const a = pc(r, v); if (a.best) assert.notEqual(a.fits[a.best], 'no'); }
});
test('every model is pinned to one exact file', () => { for (const m of CATALOG) { assert.match(m.sha, /^[0-9a-f]{64}$/); assert.match(m.url, /^https:\/\/huggingface\.co\/[\w.-]+\/[\w.-]+\/resolve\/[0-9a-f]{40}\/[\w.-]+\.gguf$/); assert.ok(m.size > G); } });
async function files(t, { flaky = 0, bad = false } = {}) {
  const data = randomBytes(900000), dir = mkdtempSync(join(tmpdir(), 'catmail-ai-')), F = { asked: 0, hold: false };
  const s = http.createServer((q, r) => { F.asked++; if (F.hold && F.asked > 4) return; if (flaky-- > 0) { r.writeHead(503); return r.end(); } const m = /bytes=(\d+)-(\d+)/.exec(q.headers.range), d = data.subarray(+m[1], +m[2] + 1); r.writeHead(206, { 'content-length': d.length }); r.end(d); }); await new Promise(k => s.listen(0, '127.0.0.1', k));
  t.after(() => { s.closeAllConnections(); s.close(); rmSync(dir, { recursive: true, force: true }); });
  const url = `http://127.0.0.1:${s.address().port}/m`, sha = bad ? 'f'.repeat(64) : createHash('sha256').update(data).digest('hex'), mk = () => { const L = new Local(dir, { catalog: [{ id: 'm', name: 'M', url, size: data.length, sha }], runtime: { size: 10, sha: 'x', url } }); L.piece = 100000; mkdirSync(join(dir, 'ai'), { recursive: true }); return L; };
  process.env.CATMAIL_LLAMA = join(dir, 'fake.js'); writeFileSync(process.env.CATMAIL_LLAMA, ''); return { F, mk, data, dir };
}
test('a download arrives whole, even over a bad connection', async t => { const { mk, data, dir } = await files(t, { flaky: 2 }), L = mk(); await L.install('m'); assert.ok(readFileSync(join(dir, 'ai/m.gguf')).equals(data)); assert.equal(L.job, null); assert.ok(!existsSync(join(dir, 'ai/m.gguf.part.json'))); });
test('a stopped download continues where it was', async t => { const { mk, F, data, dir } = await files(t); F.hold = true; let L = mk(); const p = L.install('m').catch(() => 'stopped'); while (!L.view().models[0].part) await new Promise(k => setTimeout(k, 20)); L.cancel(); assert.equal(await p, 'stopped'); assert.equal(L.error, null); F.hold = false; const had = F.asked; L = mk(); assert.ok(L.view().models[0].part >= 100000); await L.install('m'); assert.ok(F.asked - had < 9); assert.ok(readFileSync(join(dir, 'ai/m.gguf')).equals(data)); });
test('a damaged or swapped file is thrown away', async t => { const { mk, dir } = await files(t, { bad: true }), L = mk(); await assert.rejects(L.install('m'), /damaged/); assert.ok(!existsSync(join(dir, 'ai/m.gguf'))); assert.ok(!existsSync(join(dir, 'ai/m.gguf.part'))); assert.ok(!L.ready); });

const last = { from: 'Ann <ann@x.com>', text: 'What size is it? And can you come on Friday?', sent_at: 'Friday 2026-01-09 10:00' }, opts = [{ label: 'Yes', text: 'Friday works for me' }, { label: 'No', text: "I can't make Friday" }];
test('an answer only counts when its proof is in the mail', () => {
  const q = (proof, answer) => ({ greeting: 'Hi Ann,', opening: '', closing: '', sign_off: 'Thanks,\nSam', voice: 'x', questions: [{ quote: 'What size is it?', question: 'What size is it?', proof, answer, options: [{ label: 'A2', text: "It's A2" }, { label: 'A3', text: "It's A3" }] }, { quote: 'can you come on Friday?', question: 'Friday?', proof: null, answer: null, options: opts }] }), mail = [{ from: 'Bo <b@x.com>', subject: 'Poster', text: 'The poster is A2 and prints Monday.', sent_at: 'Monday 2026-01-05 10:00' }];
  const a = build(q('The poster is A2', "It's A2"), mail, last); assert.equal(a.body, "Hi Ann,\n\n[[1|It's A2.]] {{2}}\n\nThanks,\nSam"); assert.equal(a.questions[0].source, "Bo's email on 5 Jan"); assert.equal(a.questions[1].options.length, 2);
  const b = build(q('The poster is A1', "It's A1"), mail, last); assert.equal(b.questions[0].answer, null); assert.match(b.body, /\{\{1\}\}/); assert.doesNotMatch(b.body, /A1/);
  const c = build(q('What size is it?', 'Big'), mail, last); assert.equal(c.questions[0].answer, null, 'the question itself is not proof');
});
test('dates and urgency are worked out by code', () => {
  const S = new Simple({}), d = n => calendar().split('\n')[n].split(' ')[1], r = o => S.settle({ type: 'asks', sure: true, level: 'important', cat: 'Other', ask: 'Do it.', summary: 'x', why: 'y', due: null, facts: [], ...o }, { from: 'A <a@x.com>', subject: 's', text: 'By Friday' });
  assert.equal(r({ due: d(1) }).level, 'urgent'); assert.equal(r({ level: 'urgent' }).level, 'important'); assert.equal(r({ level: 'low' }).level, 'low'); assert.equal(r({ due: '2031-02-31' }).due, null); const bill = r({ type: 'todo', due: d(12) }); assert.equal(bill.needs, false); assert.equal(bill.remind, d(9)); assert.equal(r({}).ask, 'Do it');
});
test('a promise needs its words in the email, and a search only finds people it names', async () => {
  const day = calendar().split('\n')[3].split(' ')[1], S = a => new Simple({ ask: async () => a }), mail = [{ id: 1, to: ['a@x.com'], from: 'Me <me@x.com>', subject: 's', sent_at: '2026-12-26', text: "Hi, I'll send the slides soon." }], sent = async a => (await S(a).sent({}, mail)).get(1);
  assert.equal((await sent({ type: 'promised', quote: "I'll send the slides soon.", do: 'Send the slides', due: day })).promise.what, 'Send the slides'); assert.equal((await sent({ type: 'promised', quote: 'I will pay you', do: 'Pay', due: day })).promise, null); assert.equal((await sent({ type: 'neither' })).waiting, false); assert.equal((await sent({ type: 'asked', what: 'An answer' })).waiting, true);
  const people = [{ name: 'Marcus Bell', email: 'm@x.com' }, { name: 'Dr Priya Nair', email: 'p@x.com' }], find = (q, words) => S({ says: q, words, from: ['m@x.com', 'p@x.com'] }).search({ people }, q);
  assert.deepEqual((await find('unpaid invoices', ['invoice'])).from, []); const r = await find('things Priya sent me', ['Priya', ', ', 'slides']); assert.deepEqual(r.from, ['p@x.com']); assert.deepEqual(r.words, [['slides']]);
});
test('made-up days, times and amounts never reach the inbox', () => {
  const S = new Simple({}), f = (o, text) => S.settle({ type: 'asks', sure: true, level: 'urgent', cat: 'Social', ask: 'Do it', summary: 'x', why: 'y', due: null, facts: [], ...o }, { from: 'Tom Whitlock <t@x.com>', subject: 'Climbing?', text }), d = n => calendar().split('\n')[n].split(' ');
  const a = f({ ask: 'Tell Tom if Saturday at 10 am works', due: d(0)[1] }, 'Fancy climbing sometime? Whenever suits.'); assert.equal(a.ask, 'Reply to Tom Whitlock about “Climbing?”'); assert.equal(a.due, null); assert.notEqual(a.level, 'urgent');
  assert.equal(f({ ask: `Tell Tom if ${d(3)[0]} works`, due: d(3)[1] }, 'Are you free in three days this week?').ask, `Tell Tom if ${d(3)[0]} works`); assert.equal(f({ ask: 'Tell Tom if 2 pm works' }, 'Is 2pm ok?').ask, 'Tell Tom if 2 pm works');
  const bill = f({ type: 'todo', summary: 'Pay £99.', facts: [{ label: 'Amount', value: '£64.20' }, { label: 'Fee', value: '£5' }] }, 'Your bill is £64.20.'); assert.equal(bill.summary, ''); assert.equal(bill.facts.length, 1);
});
test('a computer with 8 GB gets the small model, one with 16 GB does not', () => { const pc = (gb, vram = 0) => advise({ ram: gb * 1.04e9, vram }).best; assert.equal(pc(8), 'qwen3.5-2b'); assert.equal(pc(16), 'gemma-4-e4b'); });
test('a real person asking something is never filed away quietly', () => {
  const S = new Simple({}), f = (text, o) => S.settle({ type: 'news', why: 'News', cat: 'Social' }, { from: 'Tom Whitlock <t@x.com>', subject: 'Hi', text, ...o });
  const a = f('Fancy climbing one weekend soon? Whenever suits.'); assert.equal(a.needs, true); assert.equal(a.sure, false); assert.equal(a.ask, 'Reply to Tom Whitlock about “Hi”'); assert.equal(f('Please reply to confirm.', { bulk_mail: true }).needs, true);
  assert.equal(f('Ready for summer? Shop now', { bulk_mail: true }).needs, false); assert.equal(f('Thanks, all good.\n\nOn Mon, 1 Jan, Sam wrote:\n> Are you coming?').needs, false); assert.equal(f('See https://x.com/a?b=1 for photos').needs, false);
});
