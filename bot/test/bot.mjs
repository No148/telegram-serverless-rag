// Загрузка корпуса и путь вопроса на локальной SQLite: node test/bot.mjs. Без сети, ключей и Telegram.
// Если на диске есть сборка корпуса и векторы, дополнительно сверяет поиск и контекст со списками итераций 2 и 4.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jump, kv, sqlite, state } from './fake_sdk.mjs';
import { load, prepare } from '../scripts/import.mjs';
import { vectorSet } from '../../experiments/iteration-0/scripts/real_import.mjs';

const T = '../tgcloud/'; const HERE = path.dirname(fileURLToPath(import.meta.url)); const EXP = path.join(HERE, '../../experiments');
const { default: corpus } = await import(`${T}tasks/corpus.js`); const { default: task } = await import(`${T}tasks/answer.js`); const { default: handler } = await import(`${T}handlers/message.js`); const { default: logs } = await import(`${T}tasks/log.js`); const { default: watcher } = await import(`${T}tasks/watch.js`); const { DAY_LIMIT, ceiling, dayKey } = await import(`${T}lib/budget.js`);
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
let calls; let queued; let guards; let updates = 100; let id;
const ok = (text, finish = 'stop') => ({ status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: text }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 10 } }) });
const vector = (i) => ({ status: 200, text: async () => JSON.stringify({ success: true, result: { data: [[...vec(i)]] } }) }); const hang = () => new Promise(() => {}); const down = () => ({ status: 500, text: async () => '{}' });
/** Модели и Telegram для одного вопроса. По умолчанию всё исправно. */
function world({ embed = () => vector(299), model = () => ok('STATUS: answer\nUse `send_photo` [1].'), enqueue = async () => {}, api = () => {} } = {}) {
  calls = []; queued = []; guards = []; Object.assign(state, { skip: 0, kvSet: null, kvAdd: null, kvGet: null, kvIncr: null });
  state.fetch = async (url, o) => { calls.push(url.includes('/ai/run/') ? 'embed' : 'model'); return (url.includes('/ai/run/') ? embed : model)(JSON.parse(o.body), url); };
  state.enqueue = async (...job) => { calls.push('enqueue'); await enqueue(job[0]); (job[0] === 'watch' ? guards : queued).push(job); };
  state.api = async (method, p) => { calls.push([method, p]); await api(method, p); return { message_id: 55 }; };
}
const write = (text, more = {}, update = ++updates) => { id = update; return handler({ chat: { id: 70, type: 'private' }, from: { id: 7, language_code: 'ru' }, text, ...more }, { update: { update_id: update } }); };
const answerNow = async () => { for (const [name, input] of queued.splice(0)) { assert.equal(name, 'answer'); await task(input); } };
const sent = () => calls.filter(Array.isArray); const names = () => calls.map((c) => (Array.isArray(c) ? c[0] : c)); const last = () => sent().at(-1)[1]; const log = async () => (await logs({})).at(-1);

// Обычный путь: разделы сразу, задача до отправки, затем то же сообщение заменяется ответом
world(); await write('Как отправить фото?'); assert.deepEqual(names(), ['embed', 'enqueue', 'enqueue', 'enqueue', 'sendMessage']); assert.deepEqual([last().chat_id, last().parse_mode, last().link_preview_options.is_disabled], [70, 'HTML', true]);
assert.match(last().text, /^Нашёл разделы, готовлю короткий ответ…\n\[1\] <a href="https:\/\/core\.telegram\.org\/bots\/api#s149">Section 149<\/a>\n[^]*\[5\]/);
await answerNow(); assert.deepEqual(names().slice(5), ['model', 'editMessageText']); assert.equal(last().message_id, 55); assert.equal(last().text, 'Use <code>send_photo</code> <a href="https://core.telegram.org/bots/api#s149">[1]</a>.\n\nИсточники:\n[1] <a href="https://core.telegram.org/bots/api#s149">Section 149</a>');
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
world({ enqueue: flaky }); await write('Как?'); assert.deepEqual(names(), ['embed', ...Array(5).fill('enqueue'), 'sendMessage']); assert.match(last().text, /готовлю/);
fails = 9; world({ enqueue: flaky }); await write('Как?'); assert.equal(names().filter((x) => x === 'enqueue').length, 9); assert.match(last().text, /^Подготовить ответ не удалось/); assert.match((await log()).first.queueError, /INTERNAL/);

// Модель не ответила, зависла, оборвалась или вернула пустое: разделы остаются, обещания нет
for (const [model, skip] of [[down, 0], [hang, 500], [() => ok('STATUS: answer\nНачало [1]', 'length'), 0], [() => ok('STATUS: answer if the excerpts answer the question at least in part'), 0]]) {
  world({ model }); await write('Как?'); state.skip = skip; await answerNow(); assert.equal(sent().at(-1)[0], 'editMessageText'); assert.match(last().text, /^Подготовить ответ не удалось[^]*\[5\] <a /); assert.ok((await log()).answer.error);
}
// Обработчик оборвали до записи номера сообщения: ответ приходит новым сообщением
world({ api: (m, p) => { if (/готовлю/.test(p.text)) throw new Error('обрыв'); } }); await write('Как?'); state.skip = 100; await answerNow(); assert.equal(sent().at(-1)[0], 'sendMessage'); assert.match(last().text, /Источники/); assert.equal(sent().length, 2);
// Номер записан с опозданием: задача его дожидается
world(); await write('Как?'); kv.delete(`msg:${id}`); { const go = answerNow(); await new Promise((r) => setTimeout(r, 30)); kv.set(`msg:${id}`, 56); await go; } assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 56]);
// Номер не записался с первого раза: повторяем, иначе обещание осталось бы в чате
world(); { let once = true; state.kvSet = (k) => { if (once && k.startsWith('msg:')) { once = false; throw new Error('kv'); } }; } await write('Как?'); await answerNow(); assert.deepEqual([sent().length, sent().at(-1)[0]], [2, 'editMessageText']);
// Telegram не принял разметку, затем и правку
const refuse = (test) => (m, p) => { if (test(m, p)) throw Object.assign(new Error('Bad Request'), { code: 400 }); };
world({ api: refuse((m, p) => m === 'editMessageText' && p.parse_mode) }); await write('Как?'); await answerNow(); assert.equal(sent().at(-1)[0], 'editMessageText'); assert.match(last().text, /\[1\] Section 149: https:/); assert.equal((await log()).answer.way, 'editPlain');
world({ api: refuse((m) => m === 'editMessageText') }); await write('Как?'); await answerNow(); assert.equal(sent().at(-1)[0], 'sendMessage'); assert.equal((await log()).answer.way, 'send');
// Сбой журнала не портит ответ, сбой базы даёт понятное сообщение
world(); state.kvSet = (k) => { if (k.startsWith('log:')) throw new Error('kv'); }; await write('Как?'); await answerNow(); assert.match(last().text, /Источники/); assert.equal(sent().length, 2);

// Обрыв запуска: вызов зависает навсегда и задача дальше не идёт. Ждём, пока дойдёт до этого места
const until = async (ready) => { for (let i = 0; i < 2000 && !ready(); i++) await new Promise((r) => setTimeout(r, 1)); assert.ok(ready(), 'не дождались'); };
const cutAt = async (ready) => { answerNow(); await until(ready); };
const watchNow = async () => { const [[, input]] = guards.splice(0, 1); await watcher(input); }; const record = () => kv.get(`ans:${id}`); const models = () => names().filter((x) => x === 'model').length;
const ANSWER = /^Use <code>send_photo/; const FAILED = /^Подготовить ответ не удалось[^]*\[5\] <a /;

// Ответ доставлен: обе проверки поставлены сразу и ничего не делают, текста ответа в базе уже нет
world(); await write('Как?'); assert.deepEqual(guards, [45, 300].map((delay) => ['watch', { id, after: delay }, { delay }])); await answerNow(); assert.deepEqual(record(), { status: 'answer', cited: [1], delivered: true });
{ const n = calls.length; await watchNow(); assert.equal(calls.length, n); await task({ id }); assert.equal(calls.length, n); } // повтор задачи тоже ничего не делает
// Задача потерялась до записи ответа: обещание заменяют разделы, опоздавшая задача модель не вызывает
world(); await write('Как?'); { const [[, late]] = queued.splice(0); await watchNow(); assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 55]); assert.match(last().text, FAILED); const n = calls.length; await task(late); await watchNow(); assert.equal(calls.length, n); assert.equal(models(), 0); }
// Обрыв между записью ответа и отправкой: сторож досылает тот же ответ, модель второй раз не вызываем
world({ api: (m) => (m === 'editMessageText' ? hang() : null) }); await write('Как?'); await cutAt(() => names().includes('editMessageText')); assert.ok(record().text && !record().delivered);
state.api = async (method, p) => { calls.push([method, p]); return { message_id: 55 }; }; await watchNow(); assert.match(last().text, ANSWER); assert.equal(last().message_id, 55); assert.equal(models(), 1); assert.equal(record().delivered, true); assert.deepEqual([(await log()).watch.ready, (await log()).watch.way], [true, 'edit']);
// Обрыв между отправкой и подтверждением: Telegram отвечает, что текст тот же, лишних сообщений нет
world(); await write('Как?'); { let stuck = false; state.kvSet = (k) => { if (k.startsWith('ans:')) { stuck = true; return hang(); } }; await cutAt(() => stuck); } state.kvSet = null; assert.match(last().text, ANSWER); assert.ok(!record().delivered);
state.api = async (method, p) => { calls.push([method, p]); throw Object.assign(new Error('Bot API error'), { code: 400, description: 'Bad Request: message is not modified: specified new message content' }); }; { const n = sent().length; await watchNow(); assert.equal(sent().length, n + 1); } assert.equal(sent().at(-1)[0], 'editMessageText'); assert.equal(record().delivered, true); assert.equal((await log()).watch.way, 'same');
// Telegram недоступен и задаче, и первой проверке. Нового сообщения не шлём, ответ доставляет вторая проверка
const failing = (error, method = 'editMessageText', times = Infinity) => async (m, p) => { calls.push([m, p]); if (m === method && times-- > 0) throw Object.assign(new Error('сбой'), error); return { message_id: 55 }; };
for (const error of [{ code: 429 }, { code: 502 }, {}]) {
  world(); await write('Как?'); state.api = failing(error); await answerNow(); assert.equal((await log()).answer.way, null); await watchNow(); assert.equal(names().filter((x) => x === 'sendMessage').length, 1); assert.equal(sent().filter(([m]) => m === 'editMessageText').length, error.code === 429 ? 2 : 6);
  state.api = failing(error, 'никакой'); await watchNow(); assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 55]); assert.match(last().text, ANSWER); assert.equal(models(), 1); assert.equal(record().delivered, true);
}
world(); await write('Как?'); state.api = failing({ code: 502 }, 'editMessageText', 2); await answerNow(); assert.equal((await log()).answer.way, 'edit'); assert.match(last().text, ANSWER); // короткий сбой переживает сама задача
// База не читается сторожу: вторая проверка от первой не зависит
world(); await write('Как?'); queued.length = 0; state.kvGet = () => { throw new Error('UNAVAILABLE'); }; await assert.rejects(watchNow(), /UNAVAILABLE/); state.kvGet = null; await watchNow(); assert.match(last().text, FAILED);
// Номер сообщения не прочитался с первого раза, хотя срок ожидания прошёл: повторяем. Не читается совсем: новое сообщение не шлём, ответ доставит сторож
for (const times of [1, Infinity]) {
  let left = times; world(); await write('Как?'); jump(5000); state.kvGet = (k) => { if (k.startsWith('msg:') && left-- > 0) throw new Error('UNAVAILABLE'); }; await answerNow(); assert.equal((await log()).answer.way, times === 1 ? 'edit' : null);
  state.kvGet = null; await watchNow(); assert.equal(names().filter((x) => x === 'sendMessage').length, 1); assert.equal(last().message_id, 55); assert.match(last().text, ANSWER);
}
// База не принимает ни решение, ни подтверждение, потом восстанавливается. Показанный ответ сторож не затирает:
// без записи ничего не показываем, поэтому показать и потерять след нельзя
{ const down = (k) => { if (k.startsWith('ans:')) throw new Error('UNAVAILABLE'); };
  world(); await write('Как?'); state.kvAdd = down; state.kvSet = down; state.skip = 50; await answerNow(); state.skip = 0; const shown = sent().filter(([m]) => m === 'editMessageText').map(([, p]) => p.text); state.kvAdd = null; state.kvSet = null; await watchNow();
  assert.ok(!shown.some((text) => ANSWER.test(text)) || ANSWER.test(last().text), 'сторож затёр доставленный ответ'); assert.deepEqual(shown, []); assert.match(last().text, FAILED); assert.equal(models(), 1);
  // Сбой короче запуска: задача дожидается базы и доставляет ответ сама
  let left = 6; world(); await write('Как?'); state.kvAdd = (k) => { if (k.startsWith('ans:') && left-- > 0) throw new Error('UNAVAILABLE'); }; await answerNow(); assert.match(last().text, ANSWER); assert.equal(record().delivered, true); { const n = calls.length; await watchNow(); assert.equal(calls.length, n); }
  // Решение записано, а подтверждение нет: сторож повторяет тот же ответ
  world(); await write('Как?'); state.kvSet = down; await answerNow(); assert.match(last().text, ANSWER); state.kvSet = null; await watchNow(); assert.match(last().text, ANSWER); assert.equal(record().delivered, true); assert.equal(models(), 1);
}
// Гонка: сторож успел раньше модели. Поздний ответ его решение не перезаписывает
{ let open; const gate = new Promise((r) => { open = r; }); world({ model: async () => { await gate; return ok('STATUS: answer\nUse `send_photo` [1].'); } }); await write('Как?'); const running = answerNow(); await until(() => models() === 1); await watchNow(); assert.match(last().text, FAILED); const n = calls.length; open(); await running; assert.equal(calls.length, n); assert.equal((await log()).answer.way, 'done'); }
// Обратная гонка: сторож пришёл во время доставки и отправляет тот же ответ
{ let open; const gate = new Promise((r) => { open = r; }); let first = true; world({ api: async (m) => { if (m === 'editMessageText' && first) { first = false; await gate; } } }); await write('Как?'); const running = answerNow(); await until(() => !first); await watchNow(); open(); await running; const edits = sent().filter(([m]) => m === 'editMessageText'); assert.equal(edits.length, 2); assert.equal(edits[0][1].text, edits[1][1].text); assert.match(edits[0][1].text, ANSWER); }
// Сторожа поставить не удалось: ответ не обещаем, но он придёт
world({ enqueue: async (name) => { if (name === 'watch') throw new Error('INTERNAL'); } }); await write('Как?'); assert.match(last().text, FAILED); await answerNow(); assert.match(last().text, ANSWER);
// Сторожа нет, и разделы не отправились или не записался номер: ответ уже готовится, поэтому «попробуйте ещё раз» не пишем
for (const bad of ['send', 'msg']) { const noWatch = { enqueue: async (name) => { if (name === 'watch') throw new Error('INTERNAL'); } }; world(noWatch); if (bad === 'send') state.api = failing({ code: 502 }, 'sendMessage', 1); else state.kvSet = (k) => { if (k.startsWith('msg:')) throw new Error('kv'); }; await write('Как?'); assert.equal(sent().length, 1); state.skip = 100; await answerNow(); state.skip = 0; assert.equal(sent().length, 2); assert.match(last().text, ANSWER); }
// Обработчик оборвали до отправки, задача потерялась: сторож сам присылает разделы
world({ api: (m) => (m === 'sendMessage' ? hang() : null) }); write('Как?'); await until(() => names().includes('sendMessage')); state.api = failing({}, 'никакой'); queued.length = 0; state.skip = 100; await watchNow(); state.skip = 0; assert.equal(sent().at(-1)[0], 'sendMessage'); assert.match(last().text, FAILED);
console.log('Обрывы и восстановление доставки: проверено');

// Дневной лимит. Счётчик в сотых долях нейрона, обычный ответ в этих проверках стоит 1,18
const spent = () => kv.get(dayKey(Date.now())) ?? 0; const setSpent = (x) => kv.set(dayKey(Date.now()), x); const LIMIT = DAY_LIMIT * 100; const LIMITED = /^Лимит ответов на сегодня исчерпан, он обновится в 00:00 UTC[^]*\[5\] <a /;
const ask = async (options) => { world(options); setSpent(0); await write('Как?'); await answerNow(); return spent(); };
assert.equal(await ask(), 118);
{ let during; await ask({ model: () => { during = spent(); return ok('STATUS: answer\nДа [1].'); } }); assert.ok(during > 1363, 'до ответа держим верхнюю оценку'); }
// Неудачный ответ с известным расходом: столько и списываем
for (const model of [() => ok('STATUS: answer\nНачало [1]', 'length'), () => ok('')]) { assert.equal(await ask({ model }), 118); assert.match(last().text, FAILED); }
// Ответа с расходом нет: резерв остаётся при любой ошибке, в том числе 4xx
const status = (code, body = '{}') => () => ({ status: code, text: async () => body });
// Плотный текст: на каждый байт приходится не больше токена, даже если это эмодзи
assert.ok(ceiling('gemma', [{ content: '😀'.repeat(1000) }]) * 1e6 >= 4000 * 9091 + 500 * 27273);
let hold; for (const model of [status(400), status(401), status(429), status(500), status(408), status(200, '{"choices":[{"message":{"content":"x"},"finish_reason":"stop"}]}'), () => { throw new Error('connection reset'); }]) { hold = await ask({ model }); assert.ok(hold > 1363); assert.match(last().text, FAILED); }
{ // Тайм-аут: пользователь получает разделы, резерв остаётся. Если модель всё же ответила, пока запуск жив, списываем точно
  let open; const gate = new Promise((r) => { open = r; }); world({ model: async () => { await gate; return ok('STATUS: answer\nДа [1].'); } }); setSpent(0); await write('Как?'); state.skip = 500; await answerNow(); state.skip = 0; assert.match(last().text, FAILED); assert.equal(spent(), hold);
  open(); await until(() => spent() === 118); assert.match(last().text, FAILED);
}
// Лимит исчерпан: поиск работает, модель не вызываем, счётчик не растёт. Граница включительно
world(); setSpent(LIMIT - hold + 1); await write('Как?'); await answerNow(); assert.equal(models(), 0); assert.ok(names().includes('embed')); assert.match(last().text, LIMITED); assert.equal(spent(), LIMIT - hold + 1); assert.equal((await log()).answer.error, 'дневной лимит исчерпан');
world(); setSpent(LIMIT - hold); await write('Как?'); await answerNow(); assert.equal(models(), 1); assert.match(last().text, ANSWER); assert.equal(spent(), LIMIT - hold + 118);
world(); setSpent(LIMIT); await write('How?'); await answerNow(); assert.match(last().text, /^Today&?.*answer limit is used up. It resets at 00:00 UTC/);
{ // Пять вопросов одновременно, места на два: модель вызываем ровно дважды
  let open; const gate = new Promise((r) => { open = r; }); let started = 0; world({ model: async () => { started++; await gate; return ok('STATUS: answer\nДа [1].'); } }); const from = LIMIT - 2 * hold; setSpent(from);
  for (let i = 0; i < 5; i++) await write('Как?'); const all = Promise.all(queued.splice(0).map(([, input]) => task(input))); await until(() => sent().filter(([m]) => m === 'editMessageText').length === 3); assert.ok(sent().filter(([m]) => m === 'editMessageText').every(([, p]) => LIMITED.test(p.text)));
  assert.equal(started, 2); assert.equal(spent(), LIMIT); open(); await all; assert.equal(started, 2); assert.equal(spent(), from + 2 * 118);
}
{ // Сутки UTC: за десять секунд до полуночи лимит исчерпан, после неё счёт с нуля. Начатый до полуночи вызов относится к прошлым суткам
  const DAY = 86400e3; const eve = () => jump(DAY - (Date.now() % DAY) - 10000);
  eve(); world(); setSpent(LIMIT); await write('Как?'); await answerNow(); assert.match(last().text, LIMITED); jump(10000); assert.equal(spent(), 0); world(); await write('Как?'); await answerNow(); assert.match(last().text, ANSWER); assert.equal(spent(), 118);
  eve(); const old = dayKey(Date.now()); setSpent(0); world({ model: () => { jump(11000); return ok('STATUS: answer\nДа [1].'); } }); await write('Как?'); await answerNow(); assert.notEqual(dayKey(Date.now()), old); assert.deepEqual([kv.get(old), spent()], [118, 0]);
}
// Лимит аккаунта кончился раньше нашего: объясняем так же и ничего не списываем
const problem = (code, message) => status(code, JSON.stringify({ errors: [{ message }] })); const USED_UP = "You have used up your daily free allocation of 10,000 neurons. Please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage.";
assert.equal(await ask({ model: problem(429, USED_UP) }), 0); assert.match(last().text, LIMITED);
// Похожие ошибки исчерпанием не считаем: резерв остаётся, про лимит не пишем
for (const model of [problem(503, 'Unable to calculate neurons'), problem(429, 'Unable to calculate neurons'), problem(429, 'Capacity temporarily exceeded, please try again.'), problem(503, USED_UP), problem(500, 'daily free allocation lookup failed'), () => { throw new Error(USED_UP); }]) { assert.equal(await ask({ model }), hold); assert.match(last().text, FAILED); }
// Счётчик недоступен: модель не вызываем. Не записалась только поправка: ответ доставлен, остаётся резерв
world(); state.kvIncr = () => { throw new Error('UNAVAILABLE'); }; await write('Как?'); await answerNow(); assert.equal(models(), 0); assert.match(last().text, FAILED);
world(); setSpent(0); state.kvIncr = (k, delta) => { if (delta < 0) throw new Error('UNAVAILABLE'); }; await write('Как?'); await answerNow(); assert.match(last().text, ANSWER); assert.equal(spent(), hold);
// Поправка зависла: готовый ответ её не ждёт
world(); setSpent(0); state.kvIncr = (k, delta) => (delta < 0 ? hang() : null); await write('Как?'); await answerNow(); assert.match(last().text, ANSWER);
console.log('Дневной лимит: проверено');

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
  // Верхняя оценка расхода не меньше фактического во всех ответах gemma из прогона итерации 4
  const { messagesFor } = await import(`${T}lib/llm_request.js`); const text = new Map(['iteration-1/data/dev.jsonl', 'iteration-4/data/dev-refusals.jsonl'].flatMap((f) => loadQuestions(path.join(EXP, f)).questions).map((q) => [q.id, q.question])); let closest = 0; let measured = 0;
  for (const r of rows('iteration-4/results/dev/answers.jsonl').filter((x) => x.model === 'gemma')) { const found = contexts.get(r.id).sources.map((s) => [s.section, 0, s.chunks[0]]); const most = ceiling('gemma', messagesFor(text.get(r.id), buildContext(found, await chunksFor(v.ver, found)))); const input = most - 500 * 27273 / 1e6; const real = r.input * 9091 / 1e6; assert.ok(real < input, r.id); closest = Math.max(closest, real / input); measured++; }
  assert.equal(measured, 52); console.log(`Оценка расхода: вход не больше ${Math.round(closest * 100)} % от резерва в ${measured} ответах`); // запас большой намеренно
  console.log(`Настоящий корпус: списки и контекст совпали для ${same} вопросов из 26`); assert.equal(same, 26);
}
