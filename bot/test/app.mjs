// Логика Mini App без браузера и Telegram: node test/app.mjs. Часы управляемые, облако и сервис поддельные.
import assert from 'node:assert/strict';
import { DAY, createPending, createSession, pauseAt } from '../app/session.js';
import { createHistory, nameOf, split } from '../app/history.js';
import { blocks, highlight, inline, preview } from '../app/markup.js';
import { dropped, excerpt, formula, rows } from '../app/explain.js';
import fs from 'node:fs';

// Ожидание ответа. script(имя, данные, время) отвечает за сервис
let time; const START = 1798344000000;
function play(script, { visible = () => 0 } = {}) {
  time = START; const calls = []; const ids = [];
  const s = createSession({ now: () => time, wait: async (ms) => { time += Math.max(ms, visible()); }, remember: (p) => ids.push(p.id),
    call: async (name, input) => { calls.push([name, (time - START) / 1000, input]); const r = script(name, input, time - START); if (r instanceof Error) throw r; return r; } });
  return { s, calls, ids, p: { key: 'k', at: START }, count: (name) => calls.filter((c) => c[0] === name).length };
}
const net = (more) => Object.assign(new Error('сеть'), more); const W = { id: 'q1', state: 'waiting', sources: [1] }; const A = { id: 'q1', state: 'answer', text: 'Да' }; const U = { state: 'unknown' }; const input = { text: 'Как?', ui: 'ru' };
assert.deepEqual([0, 4999, 5000, 14999, 15000, 59999, 60000].map(pauseAt), [1000, 1000, 2000, 2000, 5000, 5000, null]);
{ // Обычный путь: разделы сразу, ответ через 3 с, вопрос отправлен один раз
  const t = play((n, _, at) => (n === 'ask' || at < 3000 ? W : A)); const shown = []; assert.deepEqual(await t.s.send(t.p, input, (r) => shown.push(r.state)), A);
  assert.deepEqual(t.calls.map((c) => [c[0], c[1]]), [['ask', 0], ['result', 1], ['result', 2], ['result', 3]]); assert.deepEqual(shown, ['waiting', 'waiting', 'waiting']); assert.deepEqual(t.ids, ['q1']); assert.deepEqual(t.calls[0][2], { key: 'k', ...input });
}
{ // Минута без ответа: 5 + 5 + 9 чтений, затем только по кнопке. Поздний итог показываем
  let ready = false; const t = play(() => (ready ? A : W)); assert.deepEqual(await t.s.send(t.p, input), { ...W, state: 'late' }); assert.equal(t.count('result'), 19); assert.equal(time - START, 60000);
  assert.equal((await t.s.check(t.p)).state, 'late'); ready = true; assert.deepEqual(await t.s.check(t.p), A); assert.equal(t.count('ask'), 1);
}
{ // Запись ещё не видна: это не потеря, повторяем только чтение
  const t = play((n, _, at) => (n === 'ask' ? W : at < 4000 ? U : A)); assert.deepEqual(await t.s.send(t.p, input), A); assert.equal(t.count('ask'), 1);
}
{ // Ответ на отправку потерялся, но вопрос дошёл: находим его по ключу
  const t = play((n, _, at) => (n === 'ask' ? net() : n === 'find' ? (at < 2000 ? U : W) : A)); assert.deepEqual(await t.s.send(t.p, input), A); assert.deepEqual(t.calls.map((c) => c[0]), ['ask', 'find', 'find', 'result']); assert.equal(t.p.id, 'q1');
  // Не дошёл: говорим об этом. Повтор идёт с тем же ключом
  let online = false; const d = play((n) => (online ? (n === 'ask' ? W : A) : net())); assert.deepEqual(await d.s.send(d.p, input), { state: 'unsent' }); online = true; assert.deepEqual(await d.s.send(d.p, input), A); assert.deepEqual(d.calls.filter((c) => c[0] === 'ask').map((c) => c[2].key), ['k', 'k']);
}
{ // Ограничение частоты: выдерживаем паузу сервера
  let once = true; const t = play((n) => { if (n === 'ask') return W; if (once) { once = false; return net({ parameters: { retry_after: 7 } }); } return A; }); await t.s.send(t.p, input); assert.deepEqual(t.calls.map((c) => c[1]), [0, 1, 8]);
}
{ // Приложение было свёрнуто две минуты: при возврате одно чтение
  let first = true; const t = play((n) => (n === 'ask' ? W : A), { visible: () => { if (first) { first = false; return 120000; } return 0; } }); assert.deepEqual(await t.s.send(t.p, input), A); assert.equal(t.count('result'), 1);
}
{ // Восстановление по ключу и по ID: вопрос не отправляем. Прошло больше минуты: одно чтение
  for (const id of [undefined, 'q1']) { const t = play(() => A); t.p = { key: 'k', at: START - 3600000, ...(id && { id }) }; assert.deepEqual(await t.s.follow(t.p), A); assert.deepEqual(t.calls.map((c) => c.slice(0, 2)), [[id ? 'result' : 'find', 0]]); }
  const gone = play(() => U); gone.p.at -= 3600000; assert.deepEqual(await gone.s.follow(gone.p), { state: 'missing' }); assert.equal(gone.calls.length, 1);
  const off = play(() => net()); off.p.at -= 3600000; assert.deepEqual(await off.s.follow(off.p), { state: 'late' }); // нет сети: запись не теряем
  for (const state of ['closed', 'invalid', 'conflict', 'empty', 'failed', 'refusal']) { const t = play(() => ({ state })); assert.equal((await t.s.send(t.p, input)).state, state); assert.equal(t.calls.length, 1); }
}
{ // Ключи на устройстве: по аккаунтам, без текста, не дольше суток
  const map = new Map(); const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) }; time = START; const make = (user) => createPending({ storage, user, now: () => time });
  const mine = make(7); assert.ok(mine.put({ key: 'a', at: START, text: 'Как?' })); assert.ok(mine.put({ key: 'a', at: START, id: 'q1' })); assert.deepEqual(mine.list(), { live: [{ key: 'a', at: START, id: 'q1' }], expired: 0 }); assert.deepEqual(make(8).list().live, []); assert.doesNotMatch([...map.values()].join(), /Как/);
  mine.put({ key: 'c', at: START, done: true }); assert.ok(mine.has('c')); mine.dropAll((p) => p.done); assert.ok(!mine.has('c') && mine.has('a')); time += DAY - 1; assert.equal(mine.list().live.length, 1); time += 1; assert.deepEqual(mine.list(), { live: [], expired: 1 }); assert.equal(map.size, 0); mine.put({ key: 'b', at: time }); mine.drop('b'); assert.equal(map.size, 0);
  map.set('pending_7', '{сломано'); assert.deepEqual(mine.list().live, []); const broken = createPending({ storage: { getItem() { throw new Error('нет'); }, setItem() { throw new Error('нет'); } }, user: 7, now: () => time }); assert.deepEqual(broken.list().live, []); assert.equal(broken.put({ key: 'a', at: time }), false);
}
console.log('Отправка, ожидание и восстановление: проверено');

// История. Облако ведёт себя как на стенде: предел 4096 байт, пустая строка вместо отсутствующего ключа
function cloudOf() {
  const map = new Map(); const log = []; const self = { map, log, before: null, stuck: [] };
  self.call = (method, ...args) => {
    const done = args.pop(); log.push([method, args[0]]);
    const run = () => { switch (method) {
      case 'setItem': if (!/^[\w-]{1,128}$/.test(args[0])) return done('STORAGE_KEY_INVALID'); if (Buffer.byteLength(args[1]) > 4096) return done('DATA_TOO_LONG'); map.set(args[0], args[1]); return done(null, true);
      case 'getItem': return done(null, map.get(args[0]) ?? ''); case 'getItems': return done(null, Object.fromEntries(args[0].map((k) => [k, map.get(k) ?? '']))); case 'getKeys': return done(null, [...map.keys()]);
      case 'removeItems': args[0].forEach((k) => map.delete(k)); return done(null, true); default: throw new Error(method);
    } };
    const how = self.before?.(method, args[0]); if (how === 'stuck') self.stuck.push(run); else if (how) done(how); else run();
  };
  return self;
}
const idOf = (n) => n.toString(16).padStart(32, '0'); const rec = (n, text = 'Да [1]') => ({ id: idOf(n), at: START + n, question: 'Как?', state: 'answer', text, cited: [1], sources: [] }); const long = 'Длинный ответ 👩‍💻 `code` '.repeat(300);
const make = (c, more = {}) => createHistory({ cloud: c.call, now: () => START, timeout: 5, ...more }); const codes = (e) => e.code;
for (const size of [7, 10, 4096]) { const parts = split(long, size === 4096 ? size : 30); assert.equal(parts.join(''), long); assert.ok(parts.every((x) => Buffer.byteLength(x) <= (size === 4096 ? size : 30))); }
{ const c = cloudOf(); const h = make(c); c.map.set('set_lang', 'ru'); c.map.set('other', 'x');
  const a = await h.save(rec(1)); const b = await h.save(rec(2, long)); assert.equal(a, nameOf(rec(1))); assert.equal(c.log.filter(([m]) => m === 'setItem').length, 1 + 1 + split(JSON.stringify(rec(2, long)), 4096).length); assert.equal(c.log.filter(([m]) => m === 'setItem').at(-1)[1], b); // указатель последним
  const n = c.map.size; await h.save(rec(2, long)); assert.equal(c.map.size, n); // повтор после восстановления не создаёт дубликат
  assert.deepEqual(await h.list(), [{ name: b, star: false }, { name: a, star: false }]); assert.deepEqual(await h.read([b, a, nameOf(rec(9))]), [rec(2, long), rec(1), null]);
  await h.star(a, true); assert.deepEqual((await h.list()).map((x) => x.star), [false, true]); await h.star(a, false); assert.equal((await h.list())[1].star, false); await h.star(b, true);
  await h.remove(b); assert.deepEqual([...c.map.keys()].sort(), ['other', 'set_lang', a].sort()); await h.save(rec(3, long)); await h.star(a, true); await h.clear(); assert.deepEqual([...c.map.keys()].sort(), ['other', 'set_lang']); assert.deepEqual(await h.settings(), { lang: 'ru', history: null }); await h.set('history', 'off'); assert.equal((await h.settings()).history, 'off');
}
{ // Обрыв посреди длинного снимка: в списке его нет, повтор дописывает. Забытые части старше двух суток убираем
  const c = cloudOf(); const h = make(c); c.before = (m, k) => (m === 'setItem' && k.endsWith('_2') ? 'NETWORK' : null); await assert.rejects(h.save(rec(1, long)), { code: 'NETWORK' }); assert.equal(c.map.size, 1); assert.deepEqual(await h.list(), []); assert.equal(c.map.size, 1); c.before = null; const a = await h.save(rec(1, long)); assert.deepEqual(await h.read([a]), [rec(1, long)]);
  c.map.delete(`${a}_2`); assert.deepEqual(await h.read([a]), [null]); c.map.delete(a); await make(c, { now: () => START + 3 * DAY }).list(); assert.equal(c.map.size, 0);
}
{ // Запись зависла, её удалили, а Telegram выполнил её позже: она не должна вернуться
  const c = cloudOf(); const h = make(c); c.before = (m) => (m === 'setItem' ? 'stuck' : null); await assert.rejects(h.save(rec(1)), { code: 'TIMEOUT' }); c.before = null; await h.clear(); c.stuck.splice(0).forEach((run) => run()); await new Promise((r) => setTimeout(r, 5)); assert.equal(c.map.size, 0);
  // Без удаления поздняя запись остаётся, повтор её узнаёт
  c.before = (m) => (m === 'setItem' ? 'stuck' : null); await assert.rejects(h.save(rec(1)), { code: 'TIMEOUT' }); c.before = null; c.stuck.splice(0).forEach((run) => run()); await h.save(rec(1)); assert.equal(c.map.size, 1);
  // Выполнена, но подтверждение не пришло: считаем сохранённой
  const real = c.call; const silent = createHistory({ cloud: (m, ...args) => (m === 'setItem' ? real(m, ...args.slice(0, -1), () => {}) : real(m, ...args)), timeout: 5 }); await silent.save(rec(2)); assert.equal(c.map.size, 2);
}
{ // Место закончилось: ничего не удаляем. Удаление прошло частично: сообщаем
  const c = cloudOf(); const h = make(c); for (let n = 1; n <= 300; n++) c.map.set(nameOf(rec(n)), JSON.stringify(rec(n))); await assert.rejects(h.save(rec(301)), { code: 'FULL' }); assert.equal(c.map.size, 300); await h.remove(nameOf(rec(5))); await h.save(rec(301)); assert.equal((await h.list())[0].name, nameOf(rec(301)));
  const real = c.call; const partial = createHistory({ cloud: (m, a, ...rest) => (m === 'removeItems' ? rest.at(-1)(null, true) : real(m, a, ...rest)), timeout: 50 }); await assert.rejects(partial.clear(), { code: 'PARTIAL' }); await h.clear(); assert.equal(c.map.size, 0);
  assert.equal(await createHistory({ cloud: () => { throw new Error('WebAppMethodUnsupported'); } }).list().catch(codes), 'WebAppMethodUnsupported');
}
console.log('История в облаке: проверено');

assert.deepEqual(inline('Нет: `a[1]` и **до 5 МБ** [1][2].'), [{ text: 'Нет: ' }, { code: 'a[1]' }, { text: ' и ' }, { bold: [{ text: 'до 5 МБ' }] }, { text: ' ' }, { cite: 1 }, { cite: 2 }, { text: '.' }]);
assert.deepEqual(blocks('Раз\nдва\n\n- a\n* b\n```js\nx = "1"\n\n- y\n```\nКонец'), [{ p: [[{ text: 'Раз' }], [{ text: 'два' }]] }, { list: [[{ text: 'a' }], [{ text: 'b' }]] }, { pre: 'x = "1"\n\n- y' }, { p: [[{ text: 'Конец' }]] }]);
assert.deepEqual(blocks('<img src=x onerror=alert(1)>'), [{ p: [[{ text: '<img src=x onerror=alert(1)>' }]] }]); assert.deepEqual(blocks('```\nне закрыт'), [{ pre: 'не закрыт' }]); assert.deepEqual(blocks('```a``` b'), [{ p: [[{ code: 'a' }, { text: ' b' }]] }]);
assert.deepEqual(highlight('{"a": "b"}').filter((x) => x.kind), [{ kind: 'key', text: '"a"' }, { kind: 'string', text: '"b"' }]); assert.equal(highlight('a "b\\"c" \'d\'').map((x) => x.text).join(''), 'a "b\\"c" \'d\''); assert.equal(preview('Нет, **до** `5` МБ [1] [2].\n\nДа'), 'Нет, до 5 МБ. Да');
console.log('Разметка ответа: проверено');

// Разбор поиска: изменения мест считаем относительно способа, которым получен ответ
{ const get = (name) => structuredClone(JSON.parse(fs.readFileSync(new URL('./examples.json', import.meta.url), 'utf8')).examples.find((e) => e.name === name).result); const r = get('разбор'); const seen = (name) => rows(r, name).map(({ s, place, change }) => [place, s.title, change?.kind ?? null, change?.was ?? null]);
  assert.deepEqual(seen('dense').map((x) => x.slice(0, 3)), [[1, 'Sending files', null], [2, 'sendPhoto', null], [3, 'InputMediaPhoto', null], [4, 'sendDocument', null], [5, 'PhotoSize', null]]);
  assert.deepEqual(seen('bm25'), [[1, 'sendPhoto', 'up', 2], [2, 'getFile', 'new', 8], [3, 'setChatPhoto', 'new', null], [4, 'InputMediaPhoto', 'down', 3], [5, 'File', 'new', 12]]); assert.deepEqual(dropped(r, 'bm25').map((s) => s.title), ['Sending files', 'sendDocument', 'PhotoSize']);
  assert.deepEqual(seen('rrf').map((x) => x.slice(1)), [['sendPhoto', 'up', 2], ['InputMediaPhoto', 'up', 3], ['getFile', 'new', 8], ['PhotoSize', 'up', 5], ['File', 'new', 12]]); assert.deepEqual(dropped(r, 'rrf').map((s) => s.title), ['Sending files', 'sendDocument']); assert.deepEqual(dropped(r, 'dense'), []);
  const [one, two] = r.sections; assert.equal(formula(two, r.k, 'ru'), '1/(60+2) + 1/(60+1) = 0,0325'); assert.equal(formula(one, r.k, 'en'), '1/(60+1) = 0.0164');
  r.lists.bm25 = []; assert.deepEqual(dropped(r, 'bm25'), []); r.lists.rrf = r.lists.dense; assert.deepEqual(new Set(rows(r, 'rrf').map((x) => x.change.kind)), new Set(['same']));
  const none = get('разбор без вектора'); assert.deepEqual(rows(none, 'rrf'), []); assert.equal(rows(none, 'bm25').length, 5);
  assert.equal(excerpt('A > B\nРаз\nA > B\nдва  три'), 'Раз два три'); assert.equal(excerpt('A > B'), '');
}
console.log('Разбор поиска: проверено');
