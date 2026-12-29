// Загрузка корпуса и путь вопроса на локальной SQLite: node test/bot.mjs. Без сети, ключей и Telegram.
// Если на диске есть сборка корпуса и векторы, дополнительно сверяет поиск и контекст со списками итераций 2 и 4.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { jump, kv, sqlite, state, ttls } from './fake_sdk.mjs';
import { load, prepare } from '../scripts/import.mjs';
import { vectorSet } from '../../experiments/iteration-0/scripts/real_import.mjs';

const T = '../tgcloud/'; const HERE = path.dirname(fileURLToPath(import.meta.url)); const EXP = path.join(HERE, '../../experiments');
const { default: corpus } = await import(`${T}tasks/corpus.js`); const { default: task } = await import(`${T}tasks/answer.js`); const { default: handler } = await import(`${T}handlers/message.js`); const { default: logs } = await import(`${T}tasks/log.js`); const { default: watcher } = await import(`${T}tasks/watch.js`); const { DAY_LIMIT, QUESTIONS_PER_DAY, questionKey, takeQuestion, ceiling, dayKey } = await import(`${T}lib/budget.js`);
const { DIM, activeVersion, chunksFor, dense, lexical } = await import(`${T}lib/search.js`); const { decode } = await import(`${T}lib/corpus.js`); const { WHOLE_LIMIT, buildContext, size } = await import(`${T}lib/context.js`); const { buildContext: buildOld } = await import('../../experiments/iteration-4/frozen/context.mjs');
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
let calls; let queued; let guards; let updates = 100; let update; let id; const idOf = (channel, key, user = 7) => sha(`${channel}:${user}:${key}`).slice(0, 32);
const ok = (text, finish = 'stop') => ({ status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: text }, finish_reason: finish }], usage: { prompt_tokens: 100, completion_tokens: 10 } }) });
const vector = (i) => ({ status: 200, text: async () => JSON.stringify({ success: true, result: { data: [[...vec(i)]] } }) }); const hang = () => new Promise(() => {}); const down = () => ({ status: 500, text: async () => '{}' });
/** Модели и Telegram для одного вопроса. По умолчанию всё исправно. */
function world({ embed = () => vector(299), model = () => ok('STATUS: answer\nUse `photo` [1].'), enqueue = async () => {}, api = () => {} } = {}) {
  kv.delete(questionKey(7, Date.now())); // независимый сценарий
  calls = []; queued = []; guards = []; Object.assign(state, { skip: 0, kvSet: null, kvAdd: null, kvGet: null, kvIncr: null, kvSwap: null, cacheGet: null, reads: null, hide: null, stale: null });
  state.fetch = async (url, o) => { calls.push(url.includes('/ai/run/') ? 'embed' : 'model'); return (url.includes('/ai/run/') ? embed : model)(JSON.parse(o.body), url); };
  state.enqueue = async (...job) => { calls.push('enqueue'); await enqueue(job[0]); (job[0] === 'watch' ? guards : queued).push(job); };
  state.api = async (method, p) => { calls.push([method, p]); await api(method, p); return { message_id: 55 }; };
}
const write = (text, more = {}, number = ++updates) => { update = number; id = idOf('chat', number); return handler({ chat: { id: 70, type: 'private' }, from: { id: 7, language_code: 'ru' }, text, ...more }, { update: { update_id: update } }); };
const answerNow = async () => { for (const [name, input] of queued.splice(0)) { assert.equal(name, 'answer'); await task(input); } };
const sent = () => calls.filter(Array.isArray); const names = () => calls.map((c) => (Array.isArray(c) ? c[0] : c)); const last = () => sent().at(-1)[1]; const log = async () => (await logs({})).at(-1);

// Обычный путь: разделы сразу, задача до отправки, затем то же сообщение заменяется ответом
world(); await write('Как отправить фото?'); assert.deepEqual(names(), ['embed', 'enqueue', 'enqueue', 'enqueue', 'sendMessage']); assert.deepEqual([last().chat_id, last().parse_mode, last().link_preview_options.is_disabled], [70, 'HTML', true]);
assert.match(last().text, /^Нашёл разделы, готовлю короткий ответ…\n\[1\] <a href="https:\/\/core\.telegram\.org\/bots\/api#s149">Section 149<\/a>\n[^]*\[5\]/);
await answerNow(); assert.deepEqual(names().slice(5), ['model', 'editMessageText']); assert.equal(last().message_id, 55); assert.equal(last().text, 'Use <code>photo</code> <a href="https://core.telegram.org/bots/api#s149">[1]</a>.\n\nИсточники:\n[1] <a href="https://core.telegram.org/bots/api#s149">Section 149</a>');
{ const l = await log(); assert.equal(l.first.total >= l.first.send, true); assert.deepEqual([l.answer.way, l.answer.status, l.answer.cited], ['edit', 'answer', [1]]); assert.doesNotMatch(JSON.stringify(l), /фото|photo/); }
// Модель получает тот же контекст и вопрос, что в эксперименте
world({ model: (body) => { assert.match(body.model, /gemma-4-26b/); assert.match(body.messages[1].content, /^EXCERPTS\n\n\[1\]\nTypes > Section 149\nsend photo word298\nTypes > Section 149\nsend photo word299\n\n\[2\]/); assert.match(body.messages[1].content, /How\?\n\nReply in English\.$/); return ok('STATUS: answer part\nYes `[1]` [8].'); } });
await write('How?'); await answerNow(); assert.match(last().text, /^Yes <a [^>]+>\[1\]<\/a>\.\n\nSources:\n\[1\] /);

// Доступ: группа, канал без отправителя и повторная доставка ничего не вызывают. Постороннему один ответ в сутки, вопрос не сохраняем
world(); for (const more of [{ chat: { id: 7, type: 'group' } }, { chat: { id: 7, type: 'group' }, from: { id: 8 } }, { from: undefined }]) await write('Вопрос', more); assert.deepEqual(calls, []);
{ const before = kv.size; await write('Вопрос', { from: { id: 9 } }); assert.match(last().text, /^Доступ сейчас ограничен/); await write('/start', { from: { id: 9 } }); await write('Ещё', { from: { id: 9 } }); assert.deepEqual(names(), ['sendMessage']); assert.deepEqual([kv.size, ttls.get('closed:9')], [before + 1, 86400]); await write('/start', { from: { id: 10, language_code: 'en' } }); assert.match(last().text, /^Access is limited/); }
await write('Вопрос'); const once = calls.length; await write('Вопрос', {}, update); assert.equal(calls.length, once);
{ // Владелец не вписан: бот закрыт для всех, на /start называет человеку только его ID
  globalThis.fakeSecrets.OWNER_ID = 0; const site = globalThis.fakeSecrets.SITE_URL; delete globalThis.fakeSecrets.SITE_URL; const { default: closed } = await import(`${T}handlers/message.js?closed`); world(); const say = (text, from) => closed({ chat: { id: 1, type: 'private' }, from: { id: from }, text }, { update: { update_id: ++updates } });
  await say('Вопрос', 7); await say('Вопрос', 0); assert.deepEqual(calls, []); await say('/start', 8); assert.match(last().text, /<code>8<\/code>/); globalThis.fakeSecrets.OWNER_ID = 7; globalThis.fakeSecrets.SITE_URL = site;
  // В старом secrets.js нет SITE_URL: бот работает без кнопки. Неверный адрес тоже не ставим
  const { siteOf, buttons } = await import(`${T}lib/page.js?closed`); assert.deepEqual(buttons('a', 'ru'), {}); assert.equal(buttons('a', 'ru', { rate: true }).reply_markup.inline_keyboard.length, 1); assert.deepEqual(['https://a.b', 'https://a.b/', 'https://a.b/x', '', undefined, 0, 'http://a.b/', 'https://a', 'https://a.b/?x=1', 'https://a.b/#x', 'https://a b.c/'].map(siteOf), ['https://a.b/', 'https://a.b/', 'https://a.b/x/', ...Array(8).fill(null)]);
}
// Команды и неподходящие сообщения моделей не вызывают
world(); await write('/start'); assert.match(last().text, /Cloudflare Workers AI/); await write(undefined, { photo: [] }); assert.match(last().text, /текстом/); await write('я'.repeat(1001)); assert.match(last().text, /1000 знаков/); assert.deepEqual(new Set(names()), new Set(['sendMessage']));

// Нет вектора: поиск по словам. Зависший вызов ждём 1,5 с
for (const [embed, skip] of [[down, 0], [hang, 100]]) { world({ embed }); state.skip = skip; await write('send word42'); assert.match(last().text, /^Search by meaning is unavailable[^]*preparing[^]*#s21"/); await answerNow(); assert.match(last().text, /Sources:\n\[1\] /); assert.ok((await log()).first.embedError); }
world({ embed: down }); await write('Как это?'); assert.match(last().text, /Ничего не нашлось/); assert.equal(queued.length, 0);

// Постановка: отказы повторяем, после трёх не обещаем ответ
let fails = 2; const flaky = async () => { if (fails-- > 0) throw Object.assign(new Error('внутренняя ошибка'), { type: 'INTERNAL' }); };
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
const watchNow = async () => { const [[, input]] = guards.splice(0, 1); await watcher(input); }; const record = () => kv.get(`ans:${id}`); const done = () => kv.has(`delivery:${id}`); const models = () => names().filter((x) => x === 'model').length;
const ANSWER = /^Use <code>photo/; const FAILED = /^Подготовить ответ не удалось[^]*\[5\] <a /;

// Ответ доставлен: обе проверки поставлены сразу и ничего не делают, итог остаётся в базе без разметки чата
world(); await write('Как?'); assert.deepEqual(guards, [45, 300].map((delay) => ['watch', { id, after: delay }, { delay }])); await answerNow(); assert.deepEqual(record(), { status: 'answer', text: 'Use `photo` [1].', cited: [1] }); assert.deepEqual(kv.get(`delivery:${id}`), { way: 'edit' });
// Имени из ответа не было в тексте для модели: предупреждаем в чате, отдаём приложению, в журнал пишем только число
{ const kept = { calls, queued, guards, id, update }; world({ model: () => ok('STATUS: answer\nUse `approveChat_join_request` or `send_photo` [1].') }); await write('What about send_photo?'); await answerNow();
  assert.deepEqual(record().unknown, ['approveChat_join_request']); assert.match(last().text, /\n\n⚠️ Not in the text the model was given[^\n]*: <code>approveChat_join_request<\/code>\n\nSources:/);
  const l = await log(); assert.equal(l.answer.unknown, 1); assert.doesNotMatch(JSON.stringify(l), /approve/); ({ calls, queued, guards, id, update } = kept); }
{ const n = calls.length; await watchNow(); assert.equal(calls.length, n); await task({ id }); assert.equal(calls.length, n); } // повтор задачи тоже ничего не делает
// Задача потерялась до записи ответа: обещание заменяют разделы, опоздавшая задача модель не вызывает
world(); await write('Как?'); { const [[, late]] = queued.splice(0); await watchNow(); assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 55]); assert.match(last().text, FAILED); const n = calls.length; await task(late); await watchNow(); assert.equal(calls.length, n); assert.equal(models(), 0); }
// Обрыв между записью ответа и отправкой: сторож досылает тот же ответ, модель второй раз не вызываем
world({ api: (m) => (m === 'editMessageText' ? hang() : null) }); await write('Как?'); await cutAt(() => names().includes('editMessageText')); assert.ok(record().text && !done());
state.api = async (method, p) => { calls.push([method, p]); return { message_id: 55 }; }; await watchNow(); assert.match(last().text, ANSWER); assert.equal(last().message_id, 55); assert.equal(models(), 1); assert.ok(done()); assert.deepEqual([(await log()).watch.ready, (await log()).watch.way], [true, 'edit']);
// Обрыв между отправкой и подтверждением: Telegram отвечает, что текст тот же, лишних сообщений нет
world(); await write('Как?'); { let stuck = false; state.kvSet = (k) => { if (k.startsWith('delivery:')) { stuck = true; return hang(); } }; await cutAt(() => stuck); } state.kvSet = null; assert.match(last().text, ANSWER); assert.ok(!done());
state.api = async (method, p) => { calls.push([method, p]); throw Object.assign(new Error('Bot API error'), { code: 400, description: 'Bad Request: message is not modified: specified new message content' }); }; { const n = sent().length; await watchNow(); assert.equal(sent().length, n + 1); } assert.equal(sent().at(-1)[0], 'editMessageText'); assert.ok(done()); assert.equal((await log()).watch.way, 'same');
// Telegram недоступен и задаче, и первой проверке. Нового сообщения не шлём, ответ доставляет вторая проверка
const failing = (error, method = 'editMessageText', times = Infinity) => async (m, p) => { calls.push([m, p]); if (m === method && times-- > 0) throw Object.assign(new Error('сбой'), error); return { message_id: 55 }; };
for (const error of [{ code: 429 }, { code: 502 }, {}]) {
  world(); await write('Как?'); state.api = failing(error); await answerNow(); assert.equal((await log()).answer.way, null); await watchNow(); assert.equal(names().filter((x) => x === 'sendMessage').length, 1); assert.equal(sent().filter(([m]) => m === 'editMessageText').length, error.code === 429 ? 2 : 6);
  state.api = failing(error, 'никакой'); await watchNow(); assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 55]); assert.match(last().text, ANSWER); assert.equal(models(), 1); assert.ok(done());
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
{ const down = (k) => { if (/^(ans|delivery):/.test(k)) throw new Error('UNAVAILABLE'); };
  world(); await write('Как?'); state.kvAdd = down; state.kvSet = down; state.skip = 50; await answerNow(); state.skip = 0; const shown = sent().filter(([m]) => m === 'editMessageText').map(([, p]) => p.text); state.kvAdd = null; state.kvSet = null; await watchNow();
  assert.ok(!shown.some((text) => ANSWER.test(text)) || ANSWER.test(last().text), 'сторож затёр доставленный ответ'); assert.deepEqual(shown, []); assert.match(last().text, FAILED); assert.equal(models(), 1);
  // Сбой короче запуска: задача дожидается базы и доставляет ответ сама
  let left = 6; world(); await write('Как?'); state.kvAdd = (k) => { if (k.startsWith('ans:') && left-- > 0) throw new Error('UNAVAILABLE'); }; await answerNow(); assert.match(last().text, ANSWER); assert.ok(done()); { const n = calls.length; await watchNow(); assert.equal(calls.length, n); }
  // Решение записано, а подтверждение нет: сторож повторяет тот же ответ
  world(); await write('Как?'); state.kvSet = down; await answerNow(); assert.match(last().text, ANSWER); state.kvSet = null; await watchNow(); assert.match(last().text, ANSWER); assert.ok(done()); assert.equal(models(), 1);
}
// Гонка: сторож успел раньше модели. Поздний ответ его решение не перезаписывает
{ let open; const gate = new Promise((r) => { open = r; }); world({ model: async () => { await gate; return ok('STATUS: answer\nUse `photo` [1].'); } }); await write('Как?'); const running = answerNow(); await until(() => models() === 1); await watchNow(); assert.match(last().text, FAILED); const n = calls.length; open(); await running; assert.equal(calls.length, n); assert.equal((await log()).answer.way, 'done'); }
// Обратная гонка: сторож пришёл во время доставки и отправляет тот же ответ
{ let open; const gate = new Promise((r) => { open = r; }); let first = true; world({ api: async (m) => { if (m === 'editMessageText' && first) { first = false; await gate; } } }); await write('Как?'); const running = answerNow(); await until(() => !first); await watchNow(); open(); await running; const edits = sent().filter(([m]) => m === 'editMessageText'); assert.equal(edits.length, 2); assert.equal(edits[0][1].text, edits[1][1].text); assert.match(edits[0][1].text, ANSWER); }
// Сторожа поставить не удалось: ответ не обещаем, но он придёт
world({ enqueue: async (name) => { if (name === 'watch') throw new Error('INTERNAL'); } }); await write('Как?'); assert.match(last().text, FAILED); await answerNow(); assert.match(last().text, ANSWER);
// Сторожа нет, и разделы не отправились или не записался номер: ответ уже готовится, поэтому «попробуйте ещё раз» не пишем
for (const bad of ['send', 'msg']) { const noWatch = { enqueue: async (name) => { if (name === 'watch') throw new Error('INTERNAL'); } }; world(noWatch); if (bad === 'send') state.api = failing({ code: 502 }, 'sendMessage', 1); else state.kvSet = (k) => { if (k.startsWith('msg:')) throw new Error('kv'); }; await write('Как?'); assert.equal(sent().length, 1); state.skip = 100; await answerNow(); state.skip = 0; assert.equal(sent().length, 2); assert.match(last().text, ANSWER); }
// Обработчик оборвали до отправки, задача потерялась: сторож сам присылает разделы
world({ api: (m) => (m === 'sendMessage' ? hang() : null) }); write('Как?'); await until(() => names().includes('sendMessage')); state.api = failing({}, 'никакой'); queued.length = 0; state.skip = 100; await watchNow(); state.skip = 0; assert.equal(sent().at(-1)[0], 'sendMessage'); assert.match(last().text, FAILED);
console.log('Обрывы и восстановление доставки: проверено');

{ // Обещания в текстах совпадают с кодом: личный лимит, срок хранения, версия и дата документации, одинаковая в чате и Mini App
  const { TEXT: ui, REPO, PRIVACY } = await import('../app/text.js'); const { say: line } = await import(`${T}lib/render.js`); const { DAY_MS } = await import(`${T}lib/store.js`); assert.equal(DAY_MS, 24 * 3600e3);
  const stated = { ru: { limit: `До ${QUESTIONS_PER_DAY} новых вопросов в сутки`, kept: 'хранятся на сервере бота сутки', docs: /Bot API (?<api>\d+\.\d+) на (?<day>\d+) (?<month>[а-я]+) (?<year>\d{4}) года/ }, en: { limit: `Up to ${QUESTIONS_PER_DAY} new questions a day`, kept: 'keeps each question and answer for 24 hours', docs: /Bot API (?<api>\d+\.\d+) as of (?<month>[A-Z][a-z]+) (?<day>\d+), (?<year>\d{4})/ } }; const seen = new Set();
  const MONTHS = { ru: 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря', en: 'January February March April May June July August September October November December' };
  const dated = (s, lang) => { const m = s.match(stated[lang].docs)?.groups; const month = MONTHS[lang].split(' ').indexOf(m?.month) + 1; assert.ok(month, `нет версии или даты документации: ${s}`); return `${m.api} ${m.year}-${String(month).padStart(2, '0')}-${m.day.padStart(2, '0')}`; };
  assert.deepEqual([dated('Bot API 10.6 на 5 января 2027 года', 'ru'), dated('Bot API 10.6 as of January 5, 2027', 'en')], Array(2).fill('10.6 2027-01-05'));
  for (const [lang, x] of Object.entries(stated)) {
    world(); await write('/start', { from: { id: 7, language_code: lang } }); const { text } = last(); assert.equal(text, line(lang, 'start').html); assert.ok(text.length < 4096);
    for (const s of [text, ui[lang].rules]) { assert.ok(s.includes(x.limit), s); assert.ok(s.includes(x.kept), s); } for (const s of [REPO, PRIVACY]) assert.ok(text.includes(s));
    for (const s of [text, ui[lang].docs]) seen.add(dated(s, lang));
  }
  assert.equal(seen.size, 1); const root = path.join(EXP, 'iteration-1/local'); const { CORPUS, BUILD } = await import('../../experiments/iteration-2/data.mjs'); const file = path.join(BUILD, 'manifest.json');
  if (fs.existsSync(file)) { // в этот день страницы скачивали, и они совпали со срезом, из которого собран корпус CORPUS
    const { snapshot_id } = JSON.parse(fs.readFileSync(file, 'utf8')); const receipts = fs.readdirSync(path.join(root, 'receipts')).map((d) => JSON.parse(fs.readFileSync(path.join(root, 'receipts', d, 'manifest.json'), 'utf8')));
    const same = receipts.filter((r) => sha(JSON.stringify(['api', 'faq'].map((k) => [k, r[k].url, r[k].content_sha256]))) === snapshot_id).map((r) => `${r.api.version} ${r.api.utc.slice(0, 10)}`); assert.ok(same.includes([...seen][0]), `${[...seen]}: такой сверки нет, есть ${same}, корпус ${CORPUS.slice(0, 8)}`);
  }
}
// Дневной лимит. Счётчик в сотых долях нейрона, обычный ответ в этих проверках стоит 1,18
const spent = () => kv.get(dayKey(Date.now())) ?? 0; const setSpent = (x) => kv.set(dayKey(Date.now()), x); const LIMIT = DAY_LIMIT * 100; const LIMITED = /^Общий лимит ответов бота на сегодня исчерпан, он обновится в 00:00 UTC[^]*\[5\] <a /;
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
world(); setSpent(LIMIT - hold + 1); await write('Как?'); await answerNow(); assert.equal(models(), 0); assert.ok(names().includes('embed')); assert.match(last().text, LIMITED); assert.equal(spent(), LIMIT - hold + 1); assert.equal((await log()).answer.error, 'DAILY_LIMIT');
world(); setSpent(LIMIT - hold); await write('Как?'); await answerNow(); assert.equal(models(), 1); assert.match(last().text, ANSWER); assert.equal(spent(), LIMIT - hold + 118);
world(); setSpent(LIMIT); await write('How?'); await answerNow(); assert.match(last().text, /^The bot’s shared answer limit for today is used up. It resets at 00:00 UTC/);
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
world(); state.kvIncr = (k) => { if (k.startsWith('spent:')) throw new Error('UNAVAILABLE'); }; await write('Как?'); await answerNow(); assert.equal(models(), 0); assert.match(last().text, FAILED);
world(); setSpent(0); state.kvIncr = (k, delta) => { if (delta < 0) throw new Error('UNAVAILABLE'); }; await write('Как?'); await answerNow(); assert.match(last().text, ANSWER); assert.equal(spent(), hold);
// Поправка зависла: готовый ответ её не ждёт
world(); setSpent(0); state.kvIncr = (k, delta) => (delta < 0 ? hang() : null); await write('Как?'); await answerNow(); assert.match(last().text, ANSWER);
console.log('Дневной лимит: проверено');

{ // Чужой текст ошибки в журнал и консоль не попадает: Cloudflare и Telegram могут процитировать в нём вопрос или ответ. Остаются статус и коды
  const SECRET = 'секрет42'; const echo = (code) => status(code, JSON.stringify({ errors: [{ code: 5006, message: `bad input: ${SECRET}` }, { code: SECRET }] })); const seen = []; const { error } = console; console.error = (...a) => seen.push(a.map((x) => x?.stack ?? String(x)).join(' '));
  const logged = () => JSON.stringify([...kv].filter(([k]) => k.startsWith(`log:${id}:`))); const tg = (method) => { throw Object.assign(new Error(`can't parse: ${SECRET}`), { name: 'BotApiError', code: 400, description: SECRET, method }); };
  try {
    world({ embed: echo(400), model: echo(422) }); setSpent(0); await write(`send word42 ${SECRET}`); await answerNow(); const l = await log(); assert.deepEqual([l.first.embedError, l.answer.error], ['HTTP 400 5006', 'HTTP 422 5006']); assert.ok(!logged().includes(SECRET));
    world({ api: (m) => (m === 'sendMessage' ? null : tg(m)) }); await write(`Как ${SECRET}?`); await answerNow(); assert.deepEqual((await log()).answer.errors, ['edit: 400 editMessageText', 'editPlain: 400 editMessageText']); assert.ok(!logged().includes(SECRET));
    for (const e of [new Error(SECRET), new TypeError(SECRET), Object.assign(new Error(SECRET), { type: 'UNAVAILABLE' })]) { world(); state.kvAdd = (k) => { if (k.startsWith('q:')) throw e; }; await write(`Как ${SECRET}?`); assert.match(last().text, /Попробуйте ещё раз/); }
  } finally { console.error = error; }
  assert.equal(seen.length, 3); for (const [i, head] of ['Error', 'TypeError', 'UNAVAILABLE'].entries()) assert.ok(seen[i].startsWith(head), seen[i]); assert.doesNotMatch(seen.join(), new RegExp(SECRET));
}
console.log('Журнал без чужих текстов: проверено');

// Общий сервис. Канал app вызываем напрямую, без чата
const service = await import(`${T}lib/question.js`); const ME = { user: 7 }; let keys = 0;
const app = (text, key = `app-${++keys}`, about) => service.ask({ ...ME, channel: 'app', key, text }, about); const read = (q) => service.result({ ...ME, id: q }); const findKey = (key, channel = 'app') => service.find({ ...ME, channel, key });
const LIST = (r) => r.sources.map((s) => s.url); const plain = ({ id: _, at, expires, ...r }) => { assert.equal(expires - at, 86400e3); return r; };
{ // Из двух одновременных вопросов с одним свободным местом только один вызывает эмбеддинг.
  world(); setSpent(0);
  const key = questionKey(7, Date.now()); for (let i = 1; i < QUESTIONS_PER_DAY; i++) assert.equal(await takeQuestion(7, Date.now()), true);
  const [, a] = await Promise.all([write('Как?'), app('Как?', 'race-limit')]);
  const b = await read(id);
  assert.deepEqual([a.state, b.state].sort(), ['failed', 'waiting']);
  assert.equal((a.state === 'failed' ? a : b).reason, 'personal');
  assert.equal(names().filter((x) => x === 'embed').length, 1); assert.equal(queued.length, 1);
  assert.equal((await app('Как?', 'race-limit')).repeated, true); await findKey('race-limit');
  assert.equal(kv.get(key), QUESTIONS_PER_DAY + 1); assert.equal(spent(), 0);
  await write('Как?'); assert.match(last().text, /личный лимит.*00:00 UTC/);
  const refused = await app('How?', 'over-limit');
  assert.equal(refused.reason, 'personal'); assert.deepEqual(await read(refused.id), refused);
  assert.equal(queued.length, 1); assert.equal(ttls.get(key), 172800);
  assert.equal(await takeQuestion(8, Date.now()), true);
  assert.equal(await takeQuestion(7, Date.now() + 86400e3), true);
  const { default: check } = await import('../scripts/check_cloud.js');
  assert.deepEqual(await check({ step: 'personal', day: '2001-01-01', next: '2001-01-02' }), { allowed: 1, blocked: true, reset: true });
  world(); state.kvIncr = () => { throw new Error('kv'); };
  await assert.rejects(app('Как?', 'quota-down'), /kv/); assert.equal(names().includes('embed'), false);
}
{ // При одинаковых ответах моделей оба канала дают одинаковые разделы, источники и состояния. Чат получает сообщения, приложение нет
  const none = () => ok('STATUS: none\nВ разделах этого нет.'); const noTasks = async () => { throw new Error('INTERNAL'); }; const setup = () => setSpent(0);
  for (const [name, text, options, want, more = {}] of [
    ['точный запрос', 'send_photo', {}, 'answer', { cited: [1], method: 'rrf', lang: 'en' }], ['своими словами', 'Как отправить картинку?', {}, 'answer', { cited: [1], lang: 'ru' }],
    ['источник не назван', 'Как?', { model: () => ok('STATUS: answer\nДа.') }, 'answer', { cited: [] }], ['статуса нет', 'Как?', { model: () => ok('Да [2].') }, 'answer', { cited: [2] }],
    ['нехватка доказательств', 'Как?', { model: none }, 'refusal', { text: 'В разделах этого нет.', cited: [] }],
    ['нет вектора', 'send word42', { embed: down }, 'answer', { method: 'bm25' }], ['вектор завис', 'send word42', { embed: hang, skip: 100 }, 'answer', { method: 'bm25' }],
    ['ничего не найдено', 'Как это?', { embed: down }, 'empty', { sources: [], method: 'bm25' }],
    ['задача не поставлена', 'Как?', { enqueue: noTasks }, 'failed', { reason: 'queue' }], ['модель упала', 'Как?', { model: down }, 'failed', { reason: 'model' }], ['ответ оборван', 'Как?', { model: () => ok('STATUS: answer\nНачало', 'length') }, 'failed', { reason: 'model' }],
    ['лимит', 'Как?', { limit: true }, 'failed', { reason: 'limit' }],
  ]) {
    const seen = []; const first = [];
    for (const channel of ['chat', 'app']) {
      world(options); setup(); if (options.limit) setSpent(LIMIT); state.skip = options.skip ?? 0; let q;
      if (channel === 'chat') { await write(text); q = id; first.push(plain(await read(q))); } else { const r = await app(text); q = r.id; first.push(plain(r)); }
      state.skip = 0; await answerNow(); const n = calls.length; seen.push(plain(await read(q))); assert.equal(calls.length, n, 'чтение ничего не запускает');
      assert.equal(sent().length > 0, channel === 'chat', name); for (const [, input] of guards.splice(0)) await watcher(input); assert.equal(sent().length > 0, channel === 'chat', name); assert.deepEqual(plain(await read(q)), seen.at(-1), name);
    }
    assert.deepEqual(seen[0], seen[1], name); assert.deepEqual(first[0], first[1], name); assert.equal(seen[0].state, want, name); for (const [k, v] of Object.entries(more)) assert.deepEqual(seen[0][k], v, name);
    if (['answer', 'refusal'].includes(want)) { assert.equal(first[0].state, 'waiting'); assert.equal(first[0].sources.length, 5); assert.doesNotMatch(seen[0].text, /<|&/); } assert.deepEqual(first[0].sources, seen[0].sources);
  }
}
// Повтор отправки: тот же ID, ни поиска, ни модели, ни задач. Ключ с другим текстом отклоняем
{ world(); setSpent(0); const a = await app('Как?', 'k1'); const n = calls.length; const again = await app(' Как? ', 'k1'); assert.deepEqual(again, { ...a, repeated: true }); assert.deepEqual(await app('Другой?', 'k1'), { state: 'conflict' }); assert.equal(calls.length, n);
  await answerNow(); const m = calls.length; assert.equal((await app('Как?', 'k1')).state, 'answer'); assert.deepEqual(await findKey('k1'), await read(a.id)); assert.deepEqual(await findKey('k2'), { state: 'unknown' }); assert.deepEqual(await findKey('k1', 'chat'), { state: 'unknown' }); assert.equal(calls.length, m); assert.equal(models(), 1);
  // Две одинаковые отправки одновременно. Тот же ключ в чате это другой вопрос
  world(); const both = await Promise.all([app('Как?', 'k3'), app('Как?', 'k3')]); assert.equal(both[0].id, both[1].id); assert.equal(both.filter((r) => r.repeated).length, 1); assert.equal(names().filter((x) => x === 'embed').length, 1); assert.equal(queued.length, 1);
  world(); await write('Как?'); const same = await app('Как?', String(update)); assert.ok(!same.repeated && same.id !== id); assert.equal(queued.length, 2);
  // Ответ с ID потерялся: по ключу находим и ожидание, и готовый итог
  world(); await app('Как?', 'k4'); const back = await findKey('k4'); assert.equal(back.state, 'waiting'); await answerNow(); assert.equal((await read(back.id)).state, 'answer'); assert.equal(models(), 1); }
// Доступ проверяем до записей и моделей. Чужой, истёкший и несуществующий вопросы неразличимы
{ world(); const size = kv.size; for (const user of [8, 0, '7', undefined]) { const who = { user, channel: 'app', key: 'k5' }; assert.deepEqual(await service.ask({ ...who, text: 'Как?' }), { state: 'closed' }); assert.deepEqual(await service.result({ user }), { state: 'closed' }); assert.deepEqual(await service.find(who), { state: 'unknown' }); assert.deepEqual(await service.result({ user, id: idOf('app', 'k1') }), { state: 'unknown' }); }
  for (const [text, key, reason] of [['', 'k5', 'empty'], ['  ', 'k5', 'empty'], [undefined, 'k5', 'empty'], [{}, 'k5', 'empty'], ['я'.repeat(1001), 'k5', 'long'], ['Как?', '', 'key'], ['Как?', 'a:b', 'key'], ['Как?', 'x'.repeat(65), 'key'], ['Как?', 5, 'key'], ['Как?', null, 'key']]) assert.deepEqual(await app(text, key), { state: 'invalid', reason });
  assert.deepEqual(await service.ask({ ...ME, channel: 'x', key: 'k5', text: 'Как?' }), { state: 'invalid', reason: 'key' }); assert.equal(kv.size, size); assert.deepEqual(calls, []);
  const mine = await app('Как?'); await answerNow(); const foreign = idOf('app', 'k6', 8); kv.set(`q:${foreign}`, { ...kv.get(`q:${mine.id}`), user: 8 }); kv.set(`ans:${foreign}`, kv.get(`ans:${mine.id}`));
  for (const q of [foreign, sha('нет').slice(0, 32), '', 'constructor', '../q', null, 5]) assert.deepEqual(await read(q), { state: 'unknown' }); }
{ // Сутки: после доставки и повторных чтений итог доступен до исходного срока, поздние записи срок не продлевают
  for (const channel of ['chat', 'app']) {
    world(); setSpent(0); let q; if (channel === 'chat') { await write('Как?'); q = id; } else q = (await app('Как?')).id; jump(20000); await answerNow(); const { expires } = await read(q);
    for (const k of ['ans', ...(channel === 'chat' ? ['delivery'] : [])]) assert.ok(ttls.get(`${k}:${q}`) <= 86400 - 20 && ttls.get(`${k}:${q}`) > 86400 - 60, k);
    state.kvSet = state.kvAdd = () => { throw new Error('чтение не пишет'); }; jump(expires - Date.now() - 5000); const late = await read(q); assert.equal(late.state, 'answer'); assert.equal(late.expires, expires); assert.ok(late.text && late.sources.length === 5);
    jump(5001); assert.ok(kv.has(`q:${q}`)); assert.deepEqual(await read(q), { state: 'unknown' });
  }
}
{ // Опрос: согласованных чтений нет, пока ответа ждём. Запись ещё не видна: временное состояние, вопрос заново не задаётся
  const lag = (test) => { state.hide = (k, o) => !o?.consistent && test(k); };
  world(); setSpent(0); const r = await app('Как?', 'k7'); state.reads = []; for (let i = 0; i < 5; i++) assert.equal((await read(r.id)).state, 'waiting'); assert.deepEqual(state.reads, Array(5).fill(false));
  const n = calls.length; lag(() => true); assert.deepEqual(await read(r.id), { state: 'unknown' }); assert.deepEqual(await findKey('k7'), { state: 'unknown' }); assert.equal((await app('Как?', 'k7')).id, r.id); assert.equal(calls.length, n); state.hide = null; assert.equal((await read(r.id)).state, 'waiting');
  // Всё потерялось: через десять минут ожидание заканчивается, но перед этим перепроверяем последним значением
  await answerNow(); lag((k) => k.startsWith('ans:')); assert.equal((await read(r.id)).state, 'waiting'); jump(600001); state.reads = []; assert.equal((await read(r.id)).state, 'answer'); assert.deepEqual(state.reads, [false, true]); state.hide = null; state.reads = null;
  world(); const lost = await app('Как?'); jump(599000); assert.equal((await read(lost.id)).state, 'waiting'); jump(1100); assert.deepEqual([(await read(lost.id)).state, (await read(lost.id)).reason], ['failed', 'interrupted']);
}
{ // Поиск оборвался или сломался. Повтор с тем же ключом его не запускает
  world({ embed: hang }); state.skip = 0; app('send word42', 'k8'); await until(() => names().includes('embed')); const cutOff = idOf('app', 'k8'); let r = await read(cutOff); assert.deepEqual([r.state, r.sources, r.method], ['waiting', [], null]); assert.equal((await app('send word42', 'k8')).state, 'waiting'); assert.equal(names().filter((x) => x === 'embed').length, 1);
  const cut = structuredClone(kv.get(`q:${cutOff}`)); jump(2000); await until(() => queued.length === 1); kv.set(`q:${cutOff}`, cut); jump(8001); r = await read(cutOff); assert.deepEqual([r.state, r.reason], ['failed', 'interrupted']);
  const table = 'ALTER TABLE vectors RENAME TO gone'; world(); sqlite.exec(table); await assert.rejects(app('Как?', 'k9')); sqlite.exec('ALTER TABLE gone RENAME TO vectors'); r = await findKey('k9'); assert.deepEqual([r.state, r.reason], ['failed', 'search']); assert.equal((await app('Как?', 'k9')).repeated, true); assert.equal(models(), 0);
}
{ // Постановка не уложилась в срок. Не удалась и позже: приложение сразу узнаёт, что ответа не будет. Удалась: ждём ответ
  for (const late of ['никогда', 'отказ', 'успех']) for (const channel of ['chat', 'app']) {
    const from = Date.now(); world({ enqueue: async () => { if (late === 'никогда') await hang(); while ( Date.now() - from < 2100) await new Promise((x) => setImmediate(x)); if (late === 'отказ') throw new Error('INTERNAL'); } }); setSpent(0); state.skip = 20; let r = null;
    if (channel === 'chat') await write('Как?'); else r = await app('Как?'); state.skip = 0;
    const q = channel === 'chat' ? id : r.id; const now = await read(q); assert.deepEqual([now.state, now.reason], late === 'успех' ? ['waiting', undefined] : ['failed', 'queue'], `${late} ${channel}`); if (r) assert.deepEqual([r.state, r.reason], [now.state, now.reason]); else assert.match(last().text, FAILED);
    assert.ok(Date.now() - from < 3500); if (late === 'успех') { await answerNow(); assert.equal((await read(q)).state, 'answer'); if (channel === 'chat') assert.match(last().text, ANSWER); }
  }
  // Запись о сбое постановки не задерживает сообщение в чате
  world({ enqueue: async () => { throw new Error('INTERNAL'); } }); let first = null; state.kvAdd = (k) => { if (k.startsWith('ans:')) first ??= sent().length; }; await write('Как?'); assert.equal(first, 1);
}
{ // Запись о сбое не прошла с первого раза: повторяем, пока есть время, иначе приложение ждало бы зря
  const flakyAns = (times) => { const seen = { tries: 0 }; state.kvAdd = (k) => { if (k.startsWith('ans:') && ++seen.tries <= times) throw new Error('UNAVAILABLE'); }; return seen; };
  for (const channel of ['chat', 'app']) { world({ enqueue: async () => { throw new Error('INTERNAL'); } }); const seen = flakyAns(1); let q; if (channel === 'chat') { await write('Как?'); q = id; } else q = (await app('Как?')).id; const r = await read(q); assert.deepEqual([r.state, r.reason, r.sources.length, seen.tries], ['failed', 'queue', 5, 2], channel); }
  world(); const seen = flakyAns(1); sqlite.exec('ALTER TABLE vectors RENAME TO gone'); await assert.rejects(app('Как?', 'k10')); sqlite.exec('ALTER TABLE gone RENAME TO vectors'); const r = await findKey('k10'); assert.deepEqual([r.state, r.reason, seen.tries], ['failed', 'search', 2]);
  // База не ожила: обработчик не ждёт её дольше своего срока
  world({ enqueue: async () => { throw new Error('INTERNAL'); } }); flakyAns(Infinity); state.skip = 5; const from = Date.now(); await app('Как?'); state.skip = 0; assert.ok(Date.now() - from < 2700);
}
{ // Через десять минут чтение само записывает итог. Опоздавшая задача его не меняет и модель не вызывает
  world(); setSpent(0); let r = await app('Как?'); let [[, late]] = queued.splice(0); jump(600001); let end = await read(r.id); assert.deepEqual([end.state, end.reason, end.sources.length], ['failed', 'interrupted', 5]); await task(late); assert.equal(models(), 0); await watchNow(); assert.deepEqual(await read(r.id), end); assert.equal(spent(), 0);
  // Модель уже работала, когда срок вышел: её ответ тоже опоздал
  let open; const gate = new Promise((x) => { open = x; }); world({ model: async () => { await gate; return ok('STATUS: answer\nДа [1].'); } }); r = await app('Как?'); jump(599999); const running = answerNow(); await until(() => models() === 1); jump(10); end = await read(r.id); assert.equal(end.reason, 'interrupted'); open(); await running; assert.deepEqual(await read(r.id), end);
  // Итог не записался: окончательным его не называем, следующее чтение попробует ещё раз
  world(); r = await app('Как?'); jump(600001); state.kvAdd = () => { throw new Error('UNAVAILABLE'); }; assert.equal((await read(r.id)).state, 'waiting'); state.kvAdd = null; assert.equal((await read(r.id)).state, 'failed');
  // Вопрос из чата прочитан через сервис: обещание в чате заменит опоздавший сторож
  world(); await write('Как?'); jump(600001); assert.equal((await read(id)).state, 'failed'); await answerNow(); assert.equal(models(), 0); await watchNow(); assert.match(last().text, FAILED); assert.ok(done());
  // Поиск признан прерванным, а его запуск ещё жив и ничего не нашёл: итог прежний
  world({ embed: down }); let release; const held = new Promise((x) => { release = x; }); state.kvSet = (k) => (k.startsWith('q:') ? held : null); await app('Как это?', 'k11'); jump(10001); end = await findKey('k11'); assert.equal(end.reason, 'interrupted'); release(); await until(() => kv.get(`q:${idOf('app', 'k11')}`).sources); r = await findKey('k11'); assert.deepEqual([r.state, r.reason], ['failed', 'interrupted']);
}
// Приложение, обрыв задачи: сторож завершает ожидание без сообщений, поздний ответ итог не меняет
{ world(); setSpent(0); const r = await app('Как?'); const [[, late]] = queued.splice(0); await watchNow(); let now = await read(r.id); assert.deepEqual([now.state, now.reason, now.sources.length], ['failed', 'interrupted', 5]); await task(late); await watchNow(); assert.deepEqual(await read(r.id), now); assert.equal(models(), 0); assert.deepEqual(sent(), []);
  let open; const gate = new Promise((x) => { open = x; }); world({ model: async () => { await gate; return ok('STATUS: answer\nДа [1].'); } }); const q = await app('Как?'); const running = answerNow(); await until(() => models() === 1); await watchNow(); now = await read(q.id); assert.equal(now.reason, 'interrupted'); open(); await running; assert.deepEqual(await read(q.id), now); assert.deepEqual(sent(), []);
  assert.ok(!kv.has(`delivery:${q.id}`) && !kv.has(`msg:${q.id}`)); const l = JSON.stringify([...kv].filter(([k]) => k.startsWith(`log:${q.id}`))); assert.match(l, /"channel":"app"/); assert.doesNotMatch(l, /Как|Да|Section/); }
{ // Чат, сочетания записей. Подтверждение без итога: не делаем ничего. Итог без подтверждения: досылаем его. Нет обоих: разделы
  for (const [hasDelivery, hasAnswer, text] of [[true, false, null], [true, true, null], [false, true, ANSWER], [false, false, FAILED]]) {
    world(); setSpent(0); await write('Как?'); await answerNow(); if (!hasDelivery) kv.delete(`delivery:${id}`); if (!hasAnswer) kv.delete(`ans:${id}`); const kept = record(); const n = calls.length; await watchNow();
    if (text) { assert.equal(calls.length, n + 1); assert.match(last().text, text); assert.ok(done()); } else assert.equal(calls.length, n); if (kept) assert.deepEqual(record(), kept); assert.equal(models(), 1);
  }
  // Ошибка любого чтения: ничего не меняем, работу доделывает следующая проверка
  for (const key of ['q', 'delivery', 'ans']) { world(); await write('Как?'); queued.length = 0; const n = calls.length; const was = kv.size; state.kvGet = (k) => { if (k.startsWith(`${key}:`)) throw new Error('UNAVAILABLE'); }; await assert.rejects(watchNow(), /UNAVAILABLE/, key); assert.equal(calls.length, n); assert.equal(kv.size, was); state.kvGet = null; await watchNow(); assert.match(last().text, FAILED); assert.ok(done()); }
}
{ // Записи прежних версий: незавершённый вопрос отвечаем, доставленное не отправляем и модель заново не вызываем
  const old = async (ans) => { world(); setSpent(0); await write('Как?'); queued.length = 0; guards.length = 0; calls = []; const { user, channel, method, expires, ...q } = kv.get(`q:${id}`); const was = String(update); kv.set(`q:${was}`, { ...q, semantic: true }); kv.set(`msg:${was}`, 55); if (ans) kv.set(`ans:${was}`, ans); return was; };
  let was = await old(); await task({ id: was }); assert.deepEqual([sent().at(-1)[0], last().message_id], ['editMessageText', 55]); assert.match(last().text, ANSWER); assert.equal(kv.get(`ans:${was}`).status, 'answer'); assert.deepEqual(await read(was), { state: 'unknown' });
  was = await old({ status: 'answer', cited: [1], delivered: true }); await task({ id: was }); await watcher({ id: was, after: 45 }); assert.deepEqual(calls, []); assert.ok(!kv.has(`log:${was}:watch`));
  was = await old({ status: 'answer', cited: [1], text: { html: '<b>Да</b>', plain: 'Да' } }); await watcher({ id: was, after: 45 }); assert.equal(last().text, '<b>Да</b>'); assert.equal(models(), 0); await watcher({ id: was, after: 300 }); assert.equal(sent().length, 1);
}
{ // Дневной лимит общий: два вопроса из чата и два из приложения одновременно, места на два
  let open; const gate = new Promise((r) => { open = r; }); world({ model: async () => { await gate; return ok('STATUS: answer\nДа [1].'); } }); const from = LIMIT - 2 * hold; setSpent(from); const ids = [];
  for (let i = 0; i < 2; i++) { await write('Как?'); ids.push(id, (await app('Как?')).id); } const failedNow = () => ids.filter((q) => kv.get(`ans:${q}`)?.reason === 'limit').length; const all = Promise.all(queued.splice(0).map(([, input]) => task(input))); await until(() => failedNow() === 2); assert.equal(models(), 2); assert.equal(spent(), LIMIT); open(); await all;
  assert.equal(models(), 2); assert.equal(spent(), from + 2 * 118); assert.equal(ids.filter((q) => kv.get(`ans:${q}`).status === 'answer').length, 2);
}
{ // Endpoints Mini App: автора берём только из данных Telegram, поля user и channel из запроса не действуют
  const [send, look, seek] = await Promise.all(['ask', 'result', 'find'].map(async (name) => (await import(`${T}endpoints/${name}.js`)).default)); const as = (user) => ({ initData: { user: { id: user } } });
  world(); setSpent(0); const a = await send({ key: 'e1', text: 'Как?', user: 8, channel: 'chat' }, as(7)); assert.equal(a.state, 'waiting'); assert.equal(a.id, idOf('app', 'e1')); await answerNow();
  assert.deepEqual([(await look({ id: a.id }, as(7))).state, (await look({ id: a.id }, as(7))).question], ['answer', 'Как?']); assert.deepEqual(await seek({ key: 'e1' }, as(7)), await look({ id: a.id }, as(7)));
  const n = calls.length; for (const r of [send({ key: 'e2', text: 'Как?', user: 7 }, as(8)), look({ user: 7 }, as(8))]) assert.deepEqual(await r, { state: 'closed' }); for (const r of [look({ id: a.id, user: 7 }, as(8)), seek({ key: 'e1' }, as(8))]) assert.deepEqual(await r, { state: 'unknown' }); assert.deepEqual(await look({}, as(7)), { state: 'unknown' }); assert.equal(calls.length, n);
  // Язык: один идентификатор получает язык интерфейса, остальные вопросы свой. В чате интерфейса нет
  for (const [text, ui, want, name] of [['sendPhoto', 'ru', 'ru', 'Russian'], ['sendPhoto', 'en', 'en', 'English'], ['sendPhoto', undefined, 'en', 'English'], ['sendPhoto', 'constructor', 'en', 'English'], ['How to send?', 'ru', 'en', 'English'], ['Как?', 'en', 'ru', 'Russian']]) {
    let asked; world({ model: (body) => { asked = body.messages[1].content; return ok('STATUS: answer\nДа [1].'); } }); const r = await send({ key: `l${text.length}${ui}`, text, ui }, as(7)); assert.equal(r.lang, want, `${text} ${ui}`); await answerNow(); assert.ok(asked.endsWith(`Reply in ${name}.`), `${text} ${ui}`);
  }
}
console.log('Общий сервис, два канала: проверено');

// Разбор поиска
const { default: explain } = await import(`${T}endpoints/explain.js`); const why = (q, user = 7) => explain({ id: q }, { initData: { user: { id: user } } });
const urls = (r, name) => r.lists[name]?.map((i) => r.sections[i].section); const button = (p) => p.reply_markup?.inline_keyboard[0][0];
{ // Кнопка есть в первом сообщении и сохраняется при каждом из четырёх способов доставки, в том числе у сторожа
  const site = (lang) => ({ text: lang === 'ru' ? 'Почему этот результат?' : 'Why this result?', web_app: { url: `https://app1.example.com/?q=${id}` } }); const first = () => sent()[0][1];
  for (const [way, api] of [['edit', () => {}], ['editPlain', refuse((m, p) => m === 'editMessageText' && p.parse_mode)], ['send', refuse((m) => m === 'editMessageText')], ['sendPlain', refuse((m, p) => m === 'editMessageText' || (p.parse_mode && !/готовлю/.test(p.text)))]]) {
    for (const by of ['задача', 'сторож']) { world({ api }); setSpent(0); await write('Как?'); if (by === 'задача') await answerNow(); else await watchNow(); assert.equal((await log())[by === 'задача' ? 'answer' : 'watch'].way, way); for (const [, p] of sent()) assert.deepEqual(button(p), site('ru'), `${way} ${by}`); assert.equal(sent().length > 1, true); }
  }
  world(); await write('How?'); assert.deepEqual(button(first()), site('en')); world({ embed: down }); await write('Как это?'); assert.equal(button(last()), undefined); await write('/start'); assert.equal(button(last()), undefined);
}
{ // Разбор показывает список, по которому бот отвечал, и ровно тот текст, который получила модель. Модели и запись не нужны
  let asked; world({ model: (body) => { asked = body.messages[1].content; return ok('STATUS: answer\nДа [1] [3].'); } }); setSpent(0); const a = await app('Как send word42?'); assert.equal(kv.get(`own:${a.id}`), 7); assert.equal(ttls.get(`own:${a.id}`), 7 * 86400); assert.equal(kv.get(`q:${a.id}`).meaning.length, 20);
  let r = await why(a.id); assert.deepEqual([r.state, r.answer, r.times.model, r.times.total], ['ready', { state: 'waiting', reason: null, cited: [] }, null, null]); assert.equal(r.lists.dense.length, 5); // ответ ещё готовится, а списки уже есть
  await answerNow(); const n = calls.length; state.kvSet = state.kvAdd = () => { throw new Error('чтение не пишет'); }; r = await why(a.id); state.kvSet = state.kvAdd = null; assert.equal(calls.length, n);
  assert.deepEqual([r.question, r.method, r.answer, r.expires - r.at, r.k, r.depth], ['Как send word42?', 'rrf', { state: 'answer', reason: null, cited: [1, 3] }, 86400e3, 60, 20]);
  assert.deepEqual(r.lists.rrf.map((i) => r.sections[i].url), LIST(a)); assert.deepEqual(r.lists.rrf.map((i) => r.sections[i].n), [1, 2, 3, 4, 5]); for (const x of r.sections.filter((s) => s.n)) assert.ok(asked.includes(`[${x.n}]\n${x.text}\n\n`), x.title);
  const exact = r.sections[r.lists.bm25[0]]; assert.deepEqual([exact.section, exact.n, exact.title, exact.text, exact.bm25.place, exact.rrf.place], ['api:s21', 5, 'Section 21', 'Types > Section 21\nsend photo word42\nTypes > Section 21\nsend photo word43', 1, 5]);
  for (const x of r.sections) assert.ok(Math.abs(x.rrf.score - (x.dense ? 1 / (60 + x.dense.place) : 0) - (x.bm25 ? 1 / (60 + x.bm25.place) : 0)) < 1e-12); assert.deepEqual(r.lists.rrf.map((i) => r.sections[i].rrf.place), [1, 2, 3, 4, 5]);
  for (const k of ['embed', 'search', 'model', 'total']) assert.ok(r.times[k] >= 0 && Number.isFinite(r.times[k]), k);
  assert.equal(r.times.rrf, null); assert.equal(r.times.bm25, null);
  // Разбор старого ответа по смыслу доступен и после обновления.
  const prev = kv.get(`q:${a.id}`); const before = buildContext(prev.meaning, await chunksFor(prev.ver, prev.meaning.slice(0, 5)));
  kv.set(`q:${a.id}`, { ...prev, method: 'dense', list: prev.meaning, sources: before, words: undefined, meaning: undefined });
  const legacy = await why(a.id); assert.equal(legacy.method, 'dense'); assert.equal(legacy.lists.dense.length, 5); assert.ok(Number.isFinite(legacy.times.bm25));
  // Чат: то же, плюс время первого сообщения
  world(); await write('Как?'); await answerNow(); r = await why(id); assert.ok(r.times.first >= 0 && r.times.first !== null); assert.equal(r.answer.state, 'answer');
  // Слов вопроса в документации нет: «вместе» повторяет поиск по смыслу
  assert.deepEqual(r.lists.bm25, []); assert.deepEqual(r.lists.rrf, r.lists.dense); assert.ok(r.sections.every((x) => x.bm25 === null));
  // Журнал недоступен: разбор открывается без времени ответа
  state.kvGet = (k) => { if (k.startsWith('log:')) throw new Error('kv'); }; assert.deepEqual([(await why(id)).state, (await why(id)).times.total], ['ready', null]); state.kvGet = null;
}
{ // Исходы ответа, сбой эмбеддинга. Лимит исчерпан: модель не вызывали, времени её ответа нет
  world(); setSpent(LIMIT); const over = await app('Как?'); await answerNow(); const limited = await why(over.id); assert.equal(models(), 0); assert.deepEqual([limited.answer.reason, limited.times.model], ['limit', null]); assert.ok(limited.times.total >= 0 && limited.times.total !== null);
  for (const [options, want] of [[{ model: () => ok('STATUS: none\nНет.') }, ['refusal', null]], [{ model: down }, ['failed', 'model']]]) { world(options); setSpent(0); const a = await app('Как?'); await answerNow(); const r = await why(a.id); assert.deepEqual([r.answer.state, r.answer.reason], want); assert.equal(r.lists.dense.length, 5); }
  world({ embed: down }); const a = await app('send word42'); const r = await why(a.id); assert.deepEqual([r.method, r.lists.dense, r.lists.rrf, r.lists.bm25.length, r.times.bm25, r.times.rrf], ['bm25', null, null, 5, null, null]); assert.deepEqual(r.sections.map((x) => [x.n, x.dense, x.rrf]), [1, 2, 3, 4, 5].map((k) => [k, null, null])); assert.deepEqual(r.sections.map((x) => x.url), LIST(a));
}
{ // Доступ: неверный ID, чужой, несуществующий, без разделов, истёкший, нет прав
  world(); setSpent(0); const a = await app('Как?'); await answerNow(); for (const bad of ['', 'x', '17', null, undefined, 5, {}, a.id.toUpperCase(), `${a.id}0`]) assert.deepEqual(await why(bad), { state: 'invalid' }); for (const user of [8, 0, null]) { assert.deepEqual(await why(a.id, user), { state: 'unknown' }); assert.deepEqual(await why('f'.repeat(32), user), { state: 'unknown' }); }
  const foreign = idOf('app', 'why', 8); kv.set(`q:${foreign}`, { ...kv.get(`q:${a.id}`), user: 8 }); kv.set(`own:${foreign}`, 8); assert.deepEqual(await why(foreign), { state: 'unknown' }); kv.delete(`q:${foreign}`); assert.deepEqual(await why(foreign), { state: 'unknown' }); assert.deepEqual(await why(sha('нет').slice(0, 32)), { state: 'unknown' });
  world({ embed: down }); const none = await app('Как это?'); assert.deepEqual(await why(none.id), { state: 'unknown' });
  // Запись ещё не видна обычному чтению: перепроверяем один раз
  state.hide = (k, o) => !o?.consistent && k.startsWith('q:'); state.reads = []; assert.equal((await why(a.id)).state, 'ready'); assert.deepEqual(state.reads.slice(0, 2), [false, true]); state.hide = null; state.reads = null;
  // Видна только первая запись вопроса, ещё без разделов: тоже перепроверяем. Поиск правда не закончен: разбора нет
  const { sources, list, method, took, ...reserved } = kv.get(`q:${a.id}`); state.stale = (k, o) => (!o?.consistent && k === `q:${a.id}` ? reserved : null); state.reads = []; assert.equal((await why(a.id)).state, 'ready'); assert.deepEqual(state.reads.slice(0, 2), [false, true]);
  state.stale = (k) => (k === `q:${a.id}` ? reserved : null); assert.deepEqual(await why(a.id), { state: 'unknown' }); state.stale = null; state.reads = null;
  const q = kv.get(`q:${a.id}`); jump(q.expires - Date.now() - 5000); assert.equal((await why(a.id)).state, 'ready'); jump(5001); assert.deepEqual(await why(a.id), { state: 'expired' }); kv.delete(`q:${a.id}`); assert.deepEqual(await why(a.id), { state: 'expired' }); kv.delete(`own:${a.id}`); assert.deepEqual(await why(a.id), { state: 'unknown' });
  // Вопрос прежней версии хранит пять разделов: сравнивать нечего
  world(); const old = await app('Как?'); kv.set(`q:${old.id}`, { ...kv.get(`q:${old.id}`), method: 'dense', list: kv.get(`q:${old.id}`).meaning.slice(0, 5) }); assert.deepEqual(await why(old.id), { state: 'expired' });
  // own не записался или завис: ответ от этого не зависит
  for (const bad of [() => { throw new Error('kv'); }, hang]) { world(); setSpent(0); state.kvSet = (k) => (k.startsWith('own:') ? bad() : null); const r = await app('Как?'); assert.equal(r.state, 'waiting'); await answerNow(); assert.equal((await read(r.id)).state, 'answer'); }
}
{ // Корпус обновили после вопроса: разбор остаётся на прежней версии. Прежнюю удалили: срок истёк
  const next = docs.map(([num, c, body]) => [num, c, body.replace('photo', 'video').replace(/word(\d+)/, (_, x) => `word${600 - x}`)]); const pieces = [next.slice(0, 300), next.slice(300)].map((d, i) => ({ part: i + 1, sha: sha(JSON.stringify(d)), docs: d }));
  world(); setSpent(0); const a = await app('Как send word42?'); const was = await why(a.id); await load({ ver: 5, corpus: sha('e'), build: { n, chunksSha: sha('y'), parts: pieces }, vectors: good.vectors, call: corpus }); assert.equal((await activeVersion()).ver, 5); const now = await why(a.id); assert.deepEqual({ ...now, times: null }, { ...was, times: null }); assert.match(now.sections[0].text, /photo/);
  assert.match((await why((await app('Как send word42?')).id)).sections[0].text, /video/); await corpus({ action: 'activate', ver: 1 });
  sqlite.exec("UPDATE versions SET status = 'gone' WHERE ver = 1"); assert.deepEqual(await why(a.id), { state: 'expired' }); sqlite.exec("UPDATE versions SET status = 'ready' WHERE ver = 1");
}
assert.equal(fs.readFileSync(path.join(HERE, T, 'lib/rrf.js'), 'utf8').replaceAll('\r\n', '\n'), fs.readFileSync(path.join(EXP, 'iteration-0/tgcloud/lib/rrf.js'), 'utf8').replaceAll('\r\n', '\n')); // копия расчёта из итерации 3
console.log('Разбор поиска: проверено');

// Режимы доступа: владелец, список, все. Меняются без выкладки, для обоих каналов сразу
{ const { default: access } = await import(`${T}tasks/access.js`); const fresh = (options) => { world(options); setSpent(0); for (const u of [8, 9]) { kv.delete(questionKey(u, Date.now())); kv.delete(`closed:${u}`); } };
  let k = 0; const by = (user, text = 'Как?') => service.ask({ user, channel: 'app', key: `acc-${++k}`, text }); const closed = async (user) => (await by(user)).state === 'closed';
  fresh(); kv.delete('access'); assert.deepEqual(await access(), { mode: 'owner', guests: 0 }); assert.equal(kv.has('access'), false); assert.deepEqual([await closed(7), await closed(8)], [false, true]);
  // Испорченная запись закрывает доступ всем, кроме владельца
  for (const bad of ['public', 5, [], { mode: 'public' }, { mode: 'all', guests: [] }, { mode: 'list', guests: ['8'] }, { mode: 'public', guests: 8 }]) { fresh(); kv.set('access', bad); assert.deepEqual([await closed(7), await closed(8)], [false, true], JSON.stringify(bad)); }
  // Список: гость до включения режима не допущен, ID наружу не выводим
  kv.delete('access'); fresh(); assert.deepEqual(await access({ add: 8 }), { mode: 'owner', guests: 1 }); assert.equal(await closed(8), true); assert.deepEqual(await access({ mode: 'list' }), { mode: 'list', guests: 1 }); await access({ add: 8 });
  assert.deepEqual([await closed(7), await closed(8), await closed(9)], [false, false, true]); assert.deepEqual([await service.result({ user: 8 }), await service.result({ user: 9 })], [{ state: 'unknown' }, { state: 'closed' }]); assert.deepEqual(await access({ remove: 8 }), { mode: 'list', guests: 0 }); assert.equal(await closed(8), true);
  await Promise.all([access({ add: 8 }), access({ add: 9 })]); assert.deepEqual(kv.get('access').guests.toSorted(), [8, 9]); // одновременные правки не теряются
  const was = JSON.stringify(kv.get('access')); for (const bad of [{ mode: 'all' }, { mode: null }, { Mode: 'owner' }, { add: '8' }, { add: 0 }, { remove: 1.5 }]) await assert.rejects(access(bad), /поле|режим|гость/); assert.equal(JSON.stringify(kv.get('access')), was);
  // Для всех: у каждого свой личный лимит, чужой вопрос и разбор недоступны, группа и неверный ID по-прежнему закрыты
  await access({ mode: 'public' }); fresh(); kv.set(questionKey(8, Date.now()), 10); assert.equal((await by(8)).reason, 'personal'); const nine = await by(9); assert.equal(nine.state, 'waiting'); await answerNow();
  assert.deepEqual([(await service.result({ user: 9, id: nine.id })).state, await service.result({ user: 8, id: nine.id }), (await why(nine.id, 9)).state, await why(nine.id, 8), await why(nine.id, 7)], ['answer', { state: 'unknown' }, 'ready', { state: 'unknown' }, { state: 'unknown' }]); for (const user of [0, -1, '8', undefined, null]) assert.equal(await closed(user), true);
  fresh(); await write('Как?', { from: { id: 8 }, chat: { id: 80, type: 'private' } }); assert.equal(last().chat_id, 80); await answerNow(); assert.equal(last().chat_id, 80); assert.match(last().text, ANSWER); const n = calls.length; await write('Как?', { from: { id: 8 }, chat: { id: 81, type: 'group' } }); assert.equal(calls.length, n);
  // Доступ закрыли после вопроса: ответ приходит в оба канала, разбор открывается, новый вопрос не принимаем
  fresh(); const mine = await by(8); await write('Как?', { from: { id: 9 }, chat: { id: 90, type: 'private' } }); const chatId = idOf('chat', update, 9); await access({ mode: 'owner' }); await answerNow(); assert.equal(last().chat_id, 90); assert.match(last().text, ANSWER);
  assert.deepEqual([(await service.result({ user: 8, id: mine.id })).state, (await service.find({ user: 8, channel: 'app', key: `acc-${k}` })).state, (await why(mine.id, 8)).state, (await why(chatId, 9)).state, await closed(8)], ['answer', 'answer', 'ready', 'ready', true]);
  // Доступ закрыли, а обычное чтение ещё видит прежний режим: новых вопросов не принимаем. В чате режим читаем один раз
  { fresh(); const seen = []; state.stale = (k, o) => (k === 'access' && !o?.consistent ? { mode: 'public', guests: [] } : null); state.kvGet = (k, o) => { if (k === 'access') seen.push(Boolean(o?.consistent)); };
    assert.equal(await closed(8), true); await write('Как?', { from: { id: 8 }, chat: { id: 80, type: 'private' } }); assert.match(last().text, /^Доступ сейчас ограничен/); assert.deepEqual([names(), queued, seen], [['sendMessage'], [], [true, true]]);
    state.stale = null; await access({ mode: 'public' }); seen.length = 0; await write('Как?', { from: { id: 8 }, chat: { id: 80, type: 'private' } }); assert.deepEqual([seen, queued.length], [[true], 1]); state.kvGet = null;
    const { default: endpoint } = await import(`${T}endpoints/ask.js`); await access({ mode: 'owner' }); assert.deepEqual(await endpoint({ key: 'adm', text: 'Как?', admitted: true }, { initData: { user: { id: 8 } } }), { state: 'closed' }); } // клиент объявить себя допущенным не может
  // kv недоступен: владелец работает, остальным сбой, а не «закрыто». Поиск и модель не запускаются
  await access({ mode: 'public' }); fresh(); state.kvGet = (key) => { if (key === 'access') throw new Error('kv'); }; assert.equal(await closed(7), false); calls = []; await assert.rejects(by(8), /kv/); await assert.rejects(service.result({ user: 8 }), /kv/); await write('Как?', { from: { id: 8 } }); assert.deepEqual(names(), ['sendMessage']); assert.match(last().text, /^Не получилось обработать/);
  world(); kv.delete('access'); }
console.log('Режимы доступа: проверено');

// Оценка ответа и дневные счётчики
{ const { default: press } = await import(`${T}handlers/callback_query.js`); const { default: rateIt } = await import(`${T}endpoints/rate.js`); const { default: stats } = await import(`${T}tasks/stats.js`);
  const today = () => new Date(Date.now()).toISOString().slice(0, 10); const reset = (options) => { world(options); setSpent(0); for (const k of [...kv.keys()]) if (k.startsWith('stat:')) kv.delete(k); }; const row = async () => (await stats()).at(-1);
  const tap = (data, from = { id: 7, language_code: 'ru' }, number = ++updates) => press({ id: 'cb', from, data, message: { chat: { id: 70 }, message_id: 55 } }, { update: { update_id: number } }); const vote = (q, good, user = 7) => rateIt({ id: q, good }, { initData: { user: { id: user } } });
  const rates = () => last().reply_markup.inline_keyboard.at(-1).map((b) => b.text); const toast = () => sent().filter(([m]) => m === 'answerCallbackQuery').at(-1)[1].text; const votes = async () => { const { good, bad } = await row(); return [good, bad]; };
  const none = { model: () => ok('STATUS: none\nНет.') };

  // Кнопки приходят вместе с ответом при любом способе доставки. У обещания, сбоя и пустой выдачи их нет
  const rows = () => last().reply_markup.inline_keyboard;
  for (const api of [() => {}, refuse((m, p) => m === 'editMessageText' && p.parse_mode), refuse((m) => m === 'editMessageText'), refuse((m, p) => m === 'editMessageText' || (p.parse_mode && !/готовлю/.test(p.text)))]) {
    reset({ api }); await write('Как?'); assert.equal(rows().length, 1); await answerNow(); assert.deepEqual(rows()[1], [{ text: 'Полезно', callback_data: `r:${id}:1` }, { text: 'Не помогло', callback_data: `r:${id}:0` }]); assert.ok(rows()[1].every((b) => Buffer.byteLength(b.callback_data) <= 64)); }
  reset(none); await write('How?'); await answerNow(); assert.deepEqual(rates(), ['Helpful', 'Not helpful']); reset({ model: down }); await write('Как?'); await answerNow(); assert.equal(rows().length, 1);
  reset(); await write('Как?'); queued.length = 0; await watchNow(); assert.equal(rows().length, 1); // сторож прислал разделы без ответа

  // Оценка из чата, повторное нажатие и смена. Текста и ID автора в записи нет
  reset(); await write('Как?'); await answerNow(); await tap(`r:${id}:1`); assert.equal(toast(), 'Спасибо, оценка сохранена.'); assert.deepEqual([sent().at(-1)[0], last().chat_id, last().message_id, rates()], ['editMessageReplyMarkup', 70, 55, ['✓ Полезно', 'Не помогло']]); assert.equal(rows()[0][0].text, 'Почему этот результат?');
  assert.deepEqual(kv.get(`rate:${id}`), { good: true, lang: 'ru', channel: 'chat', state: 'answer', at: kv.get(`q:${id}`).at, update: updates }); assert.equal(ttls.get(`rate:${id}`), 30 * 86400); await tap(`r:${id}:1`); assert.deepEqual(await votes(), [1, 0]); await tap(`r:${id}:0`); assert.deepEqual([await votes(), rates()], [[0, 1], ['Полезно', '✓ Не помогло']]);
  await Promise.all([tap(`r:${id}:1`), tap(`r:${id}:1`), tap(`r:${id}:0`)]); assert.equal((await votes()).reduce((a, b) => a + b), 1); assert.equal((await votes())[0] === 1, kv.get(`rate:${id}`).good); // одновременные нажатия
  // Сторож доставил ответ ещё раз: оценка на месте
  { const kept = kv.get(`rate:${id}`); const was = await votes(); kv.delete(`delivery:${id}`); await watchNow(); assert.match(last().text, ANSWER); assert.deepEqual([kv.get(`rate:${id}`), await votes()], [kept, was]); }
  // Старое нажатие доставили ещё раз или не по порядку: действует последнее. Неудачную запись повторная доставка доделывает
  { reset(); await write('Как?'); await answerNow(); const [a, b] = [++updates, ++updates]; const A = () => tap(`r:${id}:1`, undefined, a); const B = () => tap(`r:${id}:0`, undefined, b);
    await A(); await B(); assert.deepEqual(await votes(), [0, 1]); assert.deepEqual(rates(), ['Полезно', '✓ Не помогло']); const marks = () => names().filter((x) => x === 'editMessageReplyMarkup').length; const shown = marks(); await A(); assert.deepEqual([await votes(), kv.get(`rate:${id}`).good], [[0, 1], false]); await B(); assert.deepEqual(await votes(), [0, 1]);
    const early = kv.get(`rate:${id}`); state.stale = (k) => (k === `rate:${id}` ? { ...early, good: true, update: a - 1 } : null); await A(); state.stale = (k) => (k === `rate:${id}` ? { ...early, good: true, update: a } : null); await A(); state.stale = null; assert.deepEqual([await votes(), kv.get(`rate:${id}`), marks()], [[0, 1], early, shown]); // галочка остаётся на последней оценке, даже если чтение отстало
    assert.equal((await vote(id, true)).good, true); assert.equal(kv.get(`rate:${id}`).update, b); await tap(`r:${id}:0`);
    reset(); await write('Как?'); await answerNow(); const c = ++updates; state.kvSwap = () => { throw new Error('kv'); }; await tap(`r:${id}:1`, undefined, c); state.kvSwap = null; assert.deepEqual(await votes(), [0, 0]); await tap(`r:${id}:1`, undefined, c); await tap(`r:${id}:1`, undefined, c); assert.deepEqual(await votes(), [1, 0]); }
  // Обычное чтение оценки отстало: последняя всё равно верна
  await tap(`r:${id}:0`); state.stale = (k, o) => (k === `rate:${id}` && !o?.consistent ? { good: true, lang: 'ru', channel: 'chat', state: 'answer', at: kv.get(`q:${id}`).at } : null); await tap(`r:${id}:1`); state.stale = null; assert.deepEqual([kv.get(`rate:${id}`).good, await votes()], [true, [1, 0]]);
  // Mini App: то же правило. Ответ ещё не виден обычному чтению
  reset(none); const a = await app('Как?'); assert.deepEqual(await vote(a.id, true), { state: 'unknown' }); await answerNow(); state.hide = (k, o) => !o?.consistent && k.startsWith('ans:'); assert.deepEqual(await vote(a.id, false), { state: 'rated', good: false, lang: 'ru' }); state.hide = null; assert.deepEqual(kv.get(`rate:${a.id}`), { good: false, lang: 'ru', channel: 'app', state: 'refusal', at: a.at });

  // Ответ виден, а вопрос ещё без разделов: перепроверяем
  { const { sources, list, method, took, words, meaning, ...reserved } = kv.get(`q:${a.id}`); state.stale = (k, o) => (!o?.consistent && k === `q:${a.id}` ? reserved : null); assert.equal((await vote(a.id, false)).state, 'rated'); state.stale = null; }

  // Чужой, неверный и истёкший. Ничего не записываем, но на нажатие всегда отвечаем
  { const kept = JSON.stringify([...kv]); for (const user of [8, 0, null]) assert.deepEqual(await vote(a.id, true, user), { state: 'unknown' }); for (const [q, good] of [[a.id, 1], [a.id, 'true'], [a.id, undefined], ['x', true], [null, true], [{}, true]]) assert.deepEqual(await vote(q, good), { state: 'invalid' });
    assert.deepEqual(await vote('f'.repeat(32), true), { state: 'unknown' }); await tap(`r:${a.id}:1`, { id: 8, language_code: 'en' }); assert.equal(toast(), 'This answer can’t be rated.');
    for (const data of [undefined, '', 'r', `r:${a.id}`, `r:${a.id}:2`, `r:${a.id}:1:`, `r:${a.id.slice(1)}:1`, 'x'.repeat(64)]) { const n = calls.length; await tap(data); assert.deepEqual(names().slice(n), ['answerCallbackQuery']); assert.equal(toast(), undefined); } assert.equal(JSON.stringify([...kv]), kept); }
  reset({ model: down }); const f = await app('Как?'); await answerNow(); assert.deepEqual(await vote(f.id, true), { state: 'unknown' }); // оценивать нечего
  { reset(); await write('Как?'); await answerNow(); const day = today(); const { expires } = await read(id); jump(expires - Date.now() - 5000); await tap(`r:${id}:1`); assert.notEqual(today(), day); assert.deepEqual((await stats({ days: 2 })).map((x) => [x.day, x.good]), [[day, 1], [today(), 0]]); // относим к суткам вопроса
    jump(5001); await tap(`r:${id}:0`); assert.match(toast(), /в течение суток/); assert.equal(kv.get(`rate:${id}`).good, true); }
  // Через сутки тот же ключ отправки даёт новый вопрос с прежним ID. Его оценка считается заново, прежние сутки не меняются
  for (const again of [true, false]) { reset(); const q = await app('Как?', 'reused'); await answerNow(); await vote(q.id, true); const day = today(); jump(q.expires - Date.now() + 1); for (const k of ['q', 'ans']) kv.delete(`${k}:${q.id}`);
    const next = await app('Как?', 'reused'); assert.equal(next.id, q.id); assert.ok(next.at > q.at); await answerNow(); const both = async () => (await stats({ days: 2 })).map((x) => [x.day, x.good, x.bad]);
    await vote(q.id, again); await vote(q.id, again); assert.deepEqual(await both(), [[day, 1, 0], [today(), Number(again), Number(!again)]]); await vote(q.id, !again); assert.deepEqual(await both(), [[day, 1, 0], [today(), Number(!again), Number(again)]]); }
  // kv или Telegram недоступны: сообщаем о сбое, оценка без галочки всё равно записана
  reset(); await write('Как?'); await answerNow(); state.kvSwap = () => { throw new Error('kv'); }; await tap(`r:${id}:1`); assert.match(toast(), /^Не получилось сохранить оценку/); assert.ok(!kv.has(`rate:${id}`)); state.kvSwap = null;
  state.api = async (method, p) => { calls.push([method, p]); throw new Error('Telegram'); }; await tap(`r:${id}:1`); assert.equal(kv.get(`rate:${id}`).good, true);

  // Каждый вопрос считаем один раз, повторы и сторож ничего не добавляют
  reset(); await write('Как?'); await write('Как?', {}, update); await answerNow(); await watchNow(); await task({ id }); await app('Как?', 'st1'); await app('Как?', 'st1'); await answerNow();
  world(none); await app('Как?'); await answerNow(); world({ model: down }); await app('Как?'); await answerNow(); world({ embed: down }); await app('Как это?'); world(); await app('Как?'); queued.length = 0; await watchNow(); await watchNow(); setSpent(LIMIT); await app('Как?'); await answerNow(); setSpent(150);
  kv.set(questionKey(7, Date.now()), 10); await app('Как?'); assert.deepEqual(await row(), { day: today(), asked: 7, answer: 2, refusal: 1, empty: 1, failed: { limit: 1, model: 1, interrupted: 1 }, personal: 1, good: 0, bad: 0, neurons: 1.5 });
  const keys = [...kv.keys()].filter((k) => k.startsWith('stat:')); assert.ok(keys.length && keys.every((k) => ttls.get(k) === 30 * 86400 && /^stat:\d{4}-\d\d-\d\d:[a-z]+$/.test(k)));
  assert.equal((await stats()).length, 3); assert.equal((await stats({ days: 30 })).length, 30); for (const days of [0, 31, 1.5, '3', -1]) await assert.rejects(stats({ days }), /days/);
  // Счётчики не работают или зависли: вопрос, ответ и оценка от них не зависят
  for (const bad of [() => { throw new Error('kv'); }, hang]) { reset(); state.kvIncr = (k) => (k.startsWith('stat:') ? bad() : null); await write('Как?'); await answerNow(); assert.match(last().text, ANSWER); await tap(`r:${id}:1`); assert.equal(kv.get(`rate:${id}`).good, true); }
  // Отказал cache, по которому счётчик следит за сроком. Ошибка не выходит наружу ни в одном месте вызова, и записавший итог остаётся его автором
  { let broken = false; let hits = 0; const rejected = []; const seen = (e) => rejected.push(e); process.on('unhandledRejection', seen); const fail = () => { state.kvIncr = (k) => { if (k.startsWith('stat:')) broken = true; }; state.cacheGet = () => { if (broken) { broken = false; hits++; throw new Error('cache'); } }; }; reset(); fail();
    await write('Как?'); await answerNow(); assert.match(last().text, ANSWER); await tap(`r:${id}:1`); assert.equal(toast(), 'Спасибо, оценка сохранена.'); assert.equal(hits, 3); assert.deepEqual(await votes(), [1, 0]);
    const { decide } = await import(`${T}lib/store.js`); const q = kv.get(`q:${id}`); assert.equal((await decide('own-after-cache', q, { status: 'failed', reason: 'model' }, Date.now() + 1000)).own, true);
    world({ embed: down }); fail(); assert.equal((await app('Как это?')).state, 'empty'); assert.equal(hits, 6);
    await new Promise((r) => setImmediate(r)); process.off('unhandledRejection', seen); state.kvIncr = state.cacheGet = null; assert.deepEqual(rejected, []); }
  world(); }
console.log('Оценка и дневные счётчики: проверено');
// Примеры для Mini App: у каждого те же поля, типы, состояние и причина, что у настоящего ответа сервиса
{ const { examples } = JSON.parse(fs.readFileSync(path.join(HERE, 'examples.json'), 'utf8')); let k = 0; const key = () => `example-${++k}`;
  const shape = (x) => (Array.isArray(x) ? (x.length ? [shape(x[0])] : []) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((f) => [f, ['state', 'reason', 'method', 'lang'].includes(f) ? x[f] : shape(x[f])])) : typeof x);
  const settled = async (options, text = 'Как?') => { world(options); setSpent(0); const r = await app(text, key()); await answerNow(); return read(r.id); };
  const says = (text) => ({ model: () => ok(text) }); const fresh = (text = 'Как?', name = key()) => { world(); setSpent(0); return app(text, name); };
  // Старые карточки dense всё ещё должны открываться после обновления.
  const oldWhy = async (qid) => {
    const q = kv.get(`q:${qid}`); const list = q.meaning;
    const sources = buildContext(list, await chunksFor(q.ver, list.slice(0, 5)));
    kv.set(`q:${qid}`, { ...q, method: 'dense', list, sources, words: undefined, meaning: undefined });
    return why(qid);
  };
  const real = {
    'принят': () => fresh(), 'повтор отправки': async () => { const name = key(); await fresh('Как?', name); return app('Как?', name); },
    'поиск ещё идёт': async () => { const name = key(); world({ embed: hang }); app('Как?', name); await until(() => names().includes('embed')); return findKey(name); },
    'ответ': () => settled(says('STATUS: answer\nДа [1] [2].')), 'ответ без источника': () => settled(says('STATUS: answer\nДа.')), 'имя не найдено': () => settled(says('STATUS: answer\nВызовите `approveChat_join_request` [1].')), 'поиск только по словам': () => settled({ embed: down, ...says('STATUS: answer\nYes [1].') }, 'send word42'),
    'отказ': () => settled(says('STATUS: none\nНет [1].')), 'ничего не найдено': () => settled({ embed: down }, 'Как это?'),
    'лимит исчерпан': async () => { world(); setSpent(LIMIT); const r = await app('Как?', key()); await answerNow(); setSpent(0); return read(r.id); }, 'модель не ответила': () => settled({ model: down }), 'задача не поставлена': () => settled({ enqueue: async () => { throw new Error('INTERNAL'); } }),
    'обрыв': async () => { const r = await fresh(); await watchNow(); return read(r.id); },
    'поиск сломался': async () => { const name = key(); world(); sqlite.exec('ALTER TABLE vectors RENAME TO gone'); await assert.rejects(app('Как?', name)); sqlite.exec('ALTER TABLE gone RENAME TO vectors'); return findKey(name); },
    'неизвестен': () => read(sha('нет').slice(0, 32)), 'доступ закрыт': () => service.ask({ user: 8, channel: 'app', key: key(), text: 'Как?' }), 'пустой вопрос': () => fresh('  '), 'длинный вопрос': () => fresh('я'.repeat(1001)), 'неверный ключ': () => fresh('Как?', 'a:b'),
    'ключ занят': async () => { const name = key(); await fresh('Как?', name); return app('Другой?', name); },
    'разбор': async () => { world(says('STATUS: answer\nДа [1].')); setSpent(0); await write('Как send word42?'); await answerNow(); return oldWhy(id); }, 'разбор до ответа': async () => oldWhy((await fresh('Как send word42?')).id),
    'разбор без вектора': async () => { world({ embed: down, ...says('STATUS: answer\nДа [1].') }); setSpent(0); await write('Как send word42?'); await answerNow(); return why(id); },
    'разбор истёк': async () => { const r = await fresh(); kv.delete(`q:${r.id}`); return why(r.id); }, 'разбор недоступен': () => why(sha('нет').slice(0, 32)), 'неверная ссылка': () => why('17'),
  };
  assert.deepEqual(examples.map((e) => e.name), Object.keys(real)); for (const e of examples) assert.deepEqual(shape(e.result), shape(await real[e.name]()), e.name);
}
console.log('Примеры для Mini App: проверено');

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
      const of = await chunksFor(v.ver, found.slice(0, 5)); const c = buildOld(found, of); assert.deepEqual(c.map(({ section, chunks, whole }) => ({ section, chunks, whole })), contexts.get(q.id).sources.map(({ section, chunks, whole }) => ({ section, chunks, whole })));
      // Порог бота выше, чем в эксперименте: источники те же, фрагментов не меньше, каждый раздел до порога целиком
      buildContext(found, of).forEach((s, i) => { assert.equal(s.section, c[i].section, q.id); assert.ok(c[i].chunks.every((n) => s.chunks.includes(n)), q.id); assert.equal(s.whole, of(s.section).reduce((n, [, t]) => n + size(t), 0) <= WHOLE_LIMIT, q.id); }); same++;
    }
  }
  { // sendPhoto длиннее прежнего порога на 5 знаков: от него оставался первый фрагмент без параметра photo, и бот отвечал, что отправка по ссылке не описана
    const { bySection } = await import('../../experiments/iteration-4/context.mjs'); const { loadChunks } = await import('../../experiments/iteration-2/data.mjs'); const of = bySection(loadChunks());
    for (const name of ['sendphoto', 'sendvideo', 'senddocument', 'sendaudio', 'sendvoice', 'sendanimation', 'sendlivephoto', 'sendpoll', 'sendinvoice']) { const top = [[`api:${name}`, 1, of(`api:${name}`)[0][0]]]; assert.equal(buildOld(top, of)[0].whole, false, name); assert.equal(buildContext(top, of)[0].whole, true, name); }
    assert.match(buildContext([['api:sendphoto', 1, of('api:sendphoto')[0][0]]], of)[0].text, /photo \| InputFile or String \| Yes \| .*pass an HTTP URL/);
    console.log('Длинные методы отправки: модель получает раздел целиком');
  }
  { // Разбор на 20 вопросах dev: те же разделы, места, фрагменты и баллы, что в итерациях 2 и 3
    const { questions } = loadQuestions(path.join(EXP, 'iteration-1/data/dev.jsonl')); const want = Object.fromEntries(Object.entries({ dense: 'iteration-2/results/dev/bge.jsonl', bm25: 'iteration-2/results/dev/bm25.jsonl', rrf: 'iteration-3/results/dev/rrf.jsonl' }).map(([k, f]) => [k, new Map(rows(f).map((r) => [r.id, (r.top ?? r.list.map((x) => [x.section, x.score, x.chunk])).slice(0, k === 'rrf' ? 40 : 20)]))])); let checked = 0; const empty = [];
    for (const q of questions) {
      world({ embed: () => ({ status: 200, text: async () => JSON.stringify({ success: true, result: { data: [[...cached(LOCAL, 'bge', 'query', q.question)]] } }) }) }); const { id: asked } = await app(q.question); const r = await why(asked); assert.equal(r.state, 'ready', q.id);
      assert.equal(r.method, 'rrf'); assert.deepEqual(kv.get(`q:${asked}`).list.map(([s, , c]) => [s, c]), want.rrf.get(q.id).slice(0, 5).map(([s, , c]) => [s, c]));
      for (const name of ['dense', 'bm25', 'rrf']) { const list = want[name].get(q.id); assert.deepEqual(urls(r, name), list.slice(0, 5).map((x) => x[0]), `${q.id} ${name}`);
        for (const x of r.sections) { const at = list.findIndex((y) => y[0] === x.section); if (at < 0) { assert.equal(x[name], null, `${q.id} ${name}`); continue; } assert.deepEqual([x[name].place, x[name].chunk], [at + 1, list[at][2]], `${q.id} ${name}`); assert.ok(Math.abs(x[name].score - list[at][1]) < 1e-9, `${q.id} ${name} ${x[name].score - list[at][1]}`); } }
      if (!r.lists.bm25.length) empty.push(q.id); checked++; if (process.env.EXPLAIN_OUT) fs.writeFileSync(path.join(process.env.EXPLAIN_OUT, `${q.id}.json`), JSON.stringify(r));
    }
    assert.equal(checked, 20); assert.equal(empty.length, 5); console.log(`Разбор: три списка совпали с итерациями 2 и 3 для ${checked} вопросов, BM25 пуст в ${empty.length}`);
  }
  // Верхняя оценка расхода не меньше фактического во всех ответах gemma из прогона итерации 4
  const { messagesFor } = await import(`${T}lib/llm_request.js`); const text = new Map(['iteration-1/data/dev.jsonl', 'iteration-4/data/dev-refusals.jsonl'].flatMap((f) => loadQuestions(path.join(EXP, f)).questions).map((q) => [q.id, q.question])); let closest = 0; let measured = 0;
  for (const r of rows('iteration-4/results/dev/answers.jsonl').filter((x) => x.model === 'gemma')) { const found = contexts.get(r.id).sources.map((s) => [s.section, 0, s.chunks[0]]); const most = ceiling('gemma', messagesFor(text.get(r.id), buildOld(found, await chunksFor(v.ver, found)))); const input = most - 500 * 27273 / 1e6; const real = r.input * 9091 / 1e6; assert.ok(real < input, r.id); closest = Math.max(closest, real / input); measured++; }
  assert.equal(measured, 52); console.log(`Оценка расхода: вход не больше ${Math.round(closest * 100)} % от резерва в ${measured} ответах`); // запас большой намеренно
  console.log(`Настоящий корпус: списки и контекст совпали для ${same} вопросов из 26`); assert.equal(same, 26);
}
