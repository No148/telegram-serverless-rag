// Загрузка корпуса и путь вопроса на локальной SQLite: node test/bot.mjs. Без сети, ключей и Telegram.
// Если на диске есть сборка корпуса и векторы, дополнительно сверяет поиск и контекст со списками итераций 2 и 4.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kv, sqlite, state } from './fake_sdk.mjs';
import { load, prepare } from '../scripts/import.mjs';
import { vectorSet } from '../../experiments/iteration-0/scripts/real_import.mjs';

const T = '../tgcloud/'; const HERE = path.dirname(fileURLToPath(import.meta.url)); const EXP = path.join(HERE, '../../experiments');
const { default: corpus } = await import(`${T}tasks/corpus.js`); const { default: task } = await import(`${T}tasks/answer.js`); const { default: handler } = await import(`${T}handlers/message.js`); const { default: logs } = await import(`${T}tasks/log.js`);
const { DIM, activeVersion, chunksFor, dense, lexical } = await import(`${T}lib/search.js`); const { decode } = await import(`${T}lib/corpus.js`); const { buildContext } = await import(`${T}lib/context.js`);
const sha = (x) => createHash('sha256').update(x).digest('hex'); const one = (sql) => Object.values(sqlite.prepare(sql).get())[0];

// На платформе этих функций нет
for (const e of fs.readdirSync(path.join(HERE, T), { withFileTypes: true, recursive: true })) if (e.isFile() && e.name !== 'secrets.js') assert.doesNotMatch(fs.readFileSync(path.join(e.parentPath, e.name), 'utf8').replace(/\/\/.*$/gm, ''), /\b(atob|btoa|setTimeout|setInterval|Buffer|process|require)\b/, e.name);
for (let k = 0; k < 40; k++) { const b = Buffer.from(Array.from({ length: k }, (_, i) => (i * 97 + k) & 255)); assert.deepEqual(Buffer.from(decode(b.toString('base64'))), b); }
for (const bad of ['A', 'AA A', 'AA=A', 'AAAя']) assert.throws(() => decode(bad), /base64/);

// Вымышленный корпус: 600 фрагментов, по два на раздел, три блока векторов
const n = 600; const vec = (i) => { const v = Float32Array.from({ length: DIM }, (_, k) => Math.sin(i * 1.7 + k * (1 + i / 50)) + (k === i ? 9 : 0)); const l = Math.hypot(...v); return v.map((x) => x / l); };
const docs = Array.from({ length: n }, (_, i) => [i + 1, `api:s${i >> 1}:${i & 1}:h${i}`, `Types > Section ${i >> 1}\nsend photo word${i}`]);
const parts = [docs.slice(0, 250), docs.slice(250, 500), docs.slice(500)].map((d, i) => ({ part: i + 1, sha: sha(JSON.stringify(d)), docs: d }));
const raw = Buffer.concat(Array.from({ length: n }, (_, i) => Buffer.from(vec(i).buffer))); const good = { corpus: sha('c'), build: { n, chunksSha: sha('x'), parts }, vectors: vectorSet({ n, sha: sha(raw) }, raw, []) };
const cut = (ver, at, number) => load({ ver, ...good, call: async (a) => { if (a.action === at && (!number || a.part === number)) throw new Error('обрыв'); return corpus(a); } });

await assert.rejects(cut(1, 'part', 2), /обрыв/); assert.equal(await activeVersion(), null); await assert.rejects(corpus({ action: 'activate', ver: 1 }), /состояние loading/); await assert.rejects(corpus({ action: 'index', ver: 1 }), /фрагментов 250/);
await assert.rejects(cut(1, 'vpart', 9), /обрыв/); await corpus({ action: 'index', ver: 1 }); await assert.rejects(corpus({ action: 'vblock', ver: 1, step: 0 }), /не все части/);
await assert.rejects(corpus({ action: 'part', ver: 1, ...parts[0], sha: sha('другое') }), /хеш не совпал/); await assert.rejects(corpus({ action: 'begin', ver: 1, corpus: sha('d'), sha: sha('x'), n, parts: 3, vectors: sha(raw) }), /занята другими/);
await assert.rejects(corpus({ action: 'constructor' }), /неизвестное действие/);
const seen = []; await load({ ver: 1, ...good, call: async (a) => { seen.push(a.action === 'vpart' ? a.part : a.action); return corpus(a); } }); assert.ok(!seen.includes('part') && !seen.includes(8) && seen.includes(9)); // продолжили, а не начали заново
assert.deepEqual(await activeVersion(), { ver: 1, n, total: 600 * 6 }); assert.equal(one('SELECT count(*) FROM vparts'), 0);
// Изменённые в базе текст или вектор не дают включить версию, рабочей остаётся прежняя
for (const [ver, sql, why] of [[2, "UPDATE docs SET body = 'x' WHERE id = 2000300", /содержимое в базе отличается/], [3, 'UPDATE vectors SET v = (SELECT v FROM vectors WHERE id = 3000001) WHERE id = 3000000', /векторы в базе отличаются/]]) {
  await assert.rejects(load({ ver, ...good, call: async (a) => { if (a.action === 'ready') sqlite.exec(sql); return corpus(a); } }), why); assert.equal((await activeVersion()).ver, 1);
}
const v1 = await activeVersion(); const near = await dense(v1, vec(299)); assert.deepEqual([near.length, near[0][0], near[0][2]], [5, 'api:s149', 300]); assert.ok(Math.abs(near[0][1] - 1) < 1e-6);
assert.deepEqual((await lexical(v1, 'WORD42?'))[0].filter((_, i) => i !== 1), ['api:s21', 43]); assert.deepEqual(await lexical(v1, 'Как это?'), []); assert.deepEqual(await lexical(v1, '?!'), []);
console.log('Загрузка корпуса и поиск: проверено');

// Путь вопроса
let calls; let queued; let updates = 100; let id;
const ok = (text, finish = 'stop') => ({ status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: text }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 10 } }) });
const vector = (i) => ({ status: 200, text: async () => JSON.stringify({ success: true, result: { data: [[...vec(i)]] } }) }); const hang = () => new Promise(() => {}); const down = () => ({ status: 500, text: async () => '{}' });
/** Модели и Telegram для одного вопроса. По умолчанию всё исправно. */
function world({ embed = () => vector(299), model = () => ok('STATUS: answer\nUse `send_photo` [1].'), enqueue = async () => {}, api = () => {} } = {}) {
  calls = []; queued = []; state.skip = 0; state.kvSet = null;
  state.fetch = async (url, o) => { calls.push(url.includes('/ai/run/') ? 'embed' : 'model'); return (url.includes('/ai/run/') ? embed : model)(JSON.parse(o.body), url); };
  state.enqueue = async (name, input) => { calls.push('enqueue'); await enqueue(); queued.push([name, input]); };
  state.api = async (method, p) => { calls.push([method, p]); await api(method, p); return { message_id: 55 }; };
}
const write = (text, more = {}, update = ++updates) => { id = update; return handler({ chat: { id: 70, type: 'private' }, from: { id: 7, language_code: 'ru' }, text, ...more }, { update: { update_id: update } }); };
const answerNow = async () => { for (const [name, input] of queued.splice(0)) { assert.equal(name, 'answer'); await task(input); } };
const sent = () => calls.filter(Array.isArray); const names = () => calls.map((c) => (Array.isArray(c) ? c[0] : c)); const last = () => sent().at(-1)[1]; const log = async () => (await logs({})).at(-1);

// Обычный путь: разделы сразу, задача до отправки, затем то же сообщение заменяется ответом
world(); await write('Как отправить фото?'); assert.deepEqual(names(), ['embed', 'enqueue', 'sendMessage']); assert.deepEqual([last().chat_id, last().parse_mode, last().link_preview_options.is_disabled], [70, 'HTML', true]);
assert.match(last().text, /^Нашёл разделы, готовлю короткий ответ…\n\[1\] <a href="https:\/\/core\.telegram\.org\/bots\/api#s149">Section 149<\/a>\n[^]*\[5\]/);
await answerNow(); assert.deepEqual(names().slice(3), ['model', 'editMessageText']); assert.equal(last().message_id, 55); assert.equal(last().text, 'Use <code>send_photo</code> <a href="https://core.telegram.org/bots/api#s149">[1]</a>.\n\nИсточники:\n[1] <a href="https://core.telegram.org/bots/api#s149">Section 149</a>');
{ const l = await log(); assert.equal(l.first.total >= l.first.send, true); assert.deepEqual([l.answer.way, l.answer.status, l.answer.cited], ['edit', 'answer', [1]]); assert.doesNotMatch(JSON.stringify(l), /фото|send_photo/); }
// Модель получает тот же контекст и вопрос, что в эксперименте
world({ model: (body) => { assert.match(body.model, /gemma-4-26b/); assert.match(body.messages[1].content, /^EXCERPTS\n\n\[1\]\nTypes > Section 149\nsend photo word298\nTypes > Section 149\nsend photo word299\n\n\[2\]/); assert.match(body.messages[1].content, /How\?\n\nReply in English\.$/); return ok('STATUS: answer part\nYes `[1]` [8].'); } });
await write('How?'); await answerNow(); assert.match(last().text, /^Yes <a [^>]+>\[1\]<\/a>\.\n\nSources:\n\[1\] /);

// Доступ: чужой, группа, канал без отправителя и повторная доставка ничего не вызывают
world(); for (const more of [{ from: { id: 8 } }, { from: { id: 8 }, text: '/start' }, { from: { id: '7' } }, { chat: { id: 7, type: 'group' } }, { from: undefined }]) await write('Вопрос', more);
const before = kv.size; await write('Вопрос', { from: { id: 9 } }); assert.deepEqual(calls, []); assert.equal(kv.size, before);
await write('Вопрос'); const once = calls.length; await write('Вопрос', {}, id); assert.equal(calls.length, once);
{ // Владелец не вписан: бот закрыт для всех, на /start называет человеку только его ID
  globalThis.fakeSecrets.OWNER_ID = 0; const { default: closed } = await import(`${T}handlers/message.js?closed`); world(); const say = (text, from) => closed({ chat: { id: 1, type: 'private' }, from: { id: from }, text }, { update: { update_id: ++updates } });
  await say('Вопрос', 7); await say('Вопрос', 0); assert.deepEqual(calls, []); await say('/start', 8); assert.match(last().text, /<code>8<\/code>/); globalThis.fakeSecrets.OWNER_ID = 7;
}
// Команды и неподходящие сообщения моделей не вызывают
world(); await write('/start'); assert.match(last().text, /Cloudflare Workers AI/); await write(undefined, { photo: [] }); assert.match(last().text, /текстом/); await write('я'.repeat(1001)); assert.match(last().text, /1000 знаков/); assert.deepEqual(new Set(names()), new Set(['sendMessage']));

// Нет вектора: поиск по словам. Зависший вызов ждём 1,5 с
for (const [embed, skip] of [[down, 0], [hang, 100]]) { world({ embed }); state.skip = skip; await write('send word42'); assert.match(last().text, /^Search by meaning is unavailable[^]*preparing[^]*#s21"/); await answerNow(); assert.match(last().text, /Sources:\n\[1\] /); assert.ok((await log()).first.embedError); }
world({ embed: down }); await write('Как это?'); assert.match(last().text, /Ничего не нашлось/); assert.equal(queued.length, 0);

// Постановка: отказы повторяем, после трёх не обещаем ответ
let fails = 2; const flaky = async () => { if (fails-- > 0) throw new Error('INTERNAL_ERROR_CODE'); };
world({ enqueue: flaky }); await write('Как?'); assert.deepEqual(names(), ['embed', 'enqueue', 'enqueue', 'enqueue', 'sendMessage']); assert.match(last().text, /готовлю/);
fails = 9; world({ enqueue: flaky }); await write('Как?'); assert.equal(names().filter((x) => x === 'enqueue').length, 3); assert.match(last().text, /^Подготовить ответ не удалось/); assert.match((await log()).first.queueError, /INTERNAL/);

// Модель не ответила, зависла, оборвалась или вернула пустое: разделы остаются, обещания нет
for (const [model, skip] of [[down, 0], [hang, 500], [() => ok('STATUS: answer\nНачало [1]', 'length'), 0], [() => ok('STATUS: answer if the excerpts answer the question at least in part'), 0]]) {
  world({ model }); await write('Как?'); state.skip = skip; await answerNow(); assert.equal(sent().at(-1)[0], 'editMessageText'); assert.match(last().text, /^Подготовить ответ не удалось[^]*\[5\] <a /); assert.ok((await log()).answer.error);
}
// Обработчик оборвали до записи номера сообщения: ответ приходит новым сообщением
world({ api: (m, p) => { if (/готовлю/.test(p.text)) throw new Error('обрыв'); } }); await write('Как?'); state.skip = 100; await answerNow(); assert.equal(sent().at(-1)[0], 'sendMessage'); assert.match(last().text, /Источники/); assert.equal(sent().length, 2);
// Номер записан с опозданием: задача его дожидается
world(); await write('Как?'); kv.delete(`msg:${id}`); { const go = answerNow(); await new Promise((r) => setTimeout(r, 30)); kv.set(`msg:${id}`, 56); await go; } assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 56]);
// Telegram не принял разметку, затем и правку
const refuse = (test) => (m, p) => { if (test(m, p)) throw new Error('Bad Request'); };
world({ api: refuse((m, p) => m === 'editMessageText' && p.parse_mode) }); await write('Как?'); await answerNow(); assert.equal(sent().at(-1)[0], 'editMessageText'); assert.match(last().text, /\[1\] Section 149: https:/); assert.equal((await log()).answer.way, 'editPlain');
world({ api: refuse((m) => m === 'editMessageText') }); await write('Как?'); await answerNow(); assert.equal(sent().at(-1)[0], 'sendMessage'); assert.equal((await log()).answer.way, 'send');
// Сбой журнала не портит ответ, сбой базы даёт понятное сообщение
world(); state.kvSet = (k) => { if (k.startsWith('log:')) throw new Error('kv'); }; await write('Как?'); await answerNow(); assert.match(last().text, /Источники/); assert.equal(sent().length, 2);
sqlite.exec('DELETE FROM active'); world(); const error = console.error; console.error = () => {}; await write('Как?'); console.error = error; assert.match(last().text, /Попробуйте ещё раз/);
console.log('Путь вопроса, доступ и сбои: проверено');

// Настоящий корпус: списки и контекст те же, что в экспериментах
const { BUILD, loadQuestions } = await import('../../experiments/iteration-2/data.mjs'); const { LOCAL, cached } = await import('../../experiments/iteration-2/embed.mjs');
if (!fs.existsSync(BUILD) || !fs.existsSync(path.join(LOCAL, 'vectors/bge'))) console.log('Настоящий корпус: ПРОПУЩЕНО, нет локальной сборки');
else {
  await load({ ver: 9, ...prepare(), call: corpus }); const v = await activeVersion(); const rows = (f) => fs.readFileSync(path.join(EXP, f), 'utf8').trim().split('\n').slice(1).map((l) => JSON.parse(l));
  const contexts = new Map(rows('iteration-4/results/dev/context.jsonl').map((r) => [r.id, r])); let same = 0;
  for (const [file, lists] of [['iteration-1/data/dev.jsonl', { bge: 'iteration-2/results/dev/bge.jsonl', bm25: 'iteration-2/results/dev/bm25.jsonl' }], ['iteration-4/data/dev-refusals.jsonl', { bge: 'iteration-4/results/dev-refusals/bge.jsonl' }]]) {
    const { questions } = loadQuestions(path.join(EXP, file)); const want = Object.fromEntries(Object.entries(lists).map(([k, f]) => [k, new Map(rows(f).map((r) => [r.id, r.top]))]));
    for (const q of questions) {
      const equal = (got, top) => { assert.deepEqual(got.map(([s, , c]) => [s, c]), top.map(([s, , c]) => [s, c]), q.id); got.forEach((x, i) => assert.ok(Math.abs(x[1] - top[i][1]) < 1e-9, q.id)); };
      const found = await dense(v, cached(LOCAL, 'bge', 'query', q.question), 20); equal(found, want.bge.get(q.id)); if (want.bm25) equal(await lexical(v, q.question, 20), want.bm25.get(q.id));
      const c = buildContext(found, await chunksFor(v.ver, found.slice(0, 5))); assert.deepEqual(c.map(({ section, chunks, whole }) => ({ section, chunks, whole })), contexts.get(q.id).sources.map(({ section, chunks, whole }) => ({ section, chunks, whole }))); same++;
    }
  }
  console.log(`Настоящий корпус: списки и контекст совпали для ${same} вопросов из 26`); assert.equal(same, 26);
}
