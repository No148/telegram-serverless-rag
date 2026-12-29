// Проверка общего сервиса на настоящей платформе: сторожа, доставка после обрыва, второй канал, дневной лимит, разбор поиска, режимы доступа, оценки. Около 6 минут.
//   node scripts/check.mjs [limit] [app] [why] [chat] [access] [rate] [watch]    без аргументов все разделы. Без watch около минуты
// Рабочий режим доступа не меняет, вместо него проверяет отдельную запись. Оценки ставит в тестовые сутки 2001 года.
// В настоящих счётчиках за сегодня остаются три вопроса с ответами и два interrupted от сторожей.
// Пишет в чат владельца шесть тестовых сообщений, три раза вызывает модель. Тестовые записи в конце удаляет. Итог каждого прогона без ID и текстов дописывает в experiments/iteration-4/results/platform.jsonl
// Красный app или chat с причиной model или limit значит, что сервис отказ обработал, но ответа модели мы не увидели.
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveToken } from '../node_modules/@tgcloud/cli/src/core/credentials.js';
import { getFiles, getWebhook, runFunction } from '../node_modules/@tgcloud/cli/src/api/endpoints.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)); process.chdir(path.join(HERE, '..'));
const OUT = '../experiments/iteration-4/results/platform.jsonl'; const STAND = 'app9155181806:';
const token = await resolveToken(); if (token.startsWith(STAND)) throw new Error('это бот стенда');
const sources = { 'tasks/check': fs.readFileSync('scripts/check_cloud.js', 'utf8') };
for (const e of fs.readdirSync('tgcloud', { withFileTypes: true, recursive: true })) if (e.isFile() && e.name.endsWith('.js')) {
  const p = path.join(e.parentPath, e.name).replaceAll('\\', '/'); sources[p.replace(/^tgcloud\//, '').replace(/\.js$/, '')] = fs.readFileSync(p, 'utf8');
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const READS = ['state', 'result', 'find', 'counter', 'idOf', 'why', 'enter', 'reread', 'stats']; // только их можно повторить после обрыва связи: ничего не записывают и не отправляют
let retried = 0;
const run = async (step, args = {}, code = sources) => {
  for (let left = READS.includes(step) ? 3 : 1; ; left--) try { return (await runFunction(token, 'tasks/check', code, { step, ...args })).result; } catch (e) {
    if (left === 1 || (e.status && e.status < 500)) throw new Error(`${step}: ${e.status ?? ''} ${String(e.description || e.message).slice(0, 200)}`);
    retried++; console.log(`повтор ${step}: ${e.status ?? 'обрыв связи'}`); await wait(2000);
  }
};
const hex = () => randomBytes(16).toString('hex'); const tag = randomBytes(6).toString('hex'); const ids = []; const newId = () => { const id = hex(); ids.push(id); return id; };
const checks = []; const check = (name, ok, seen) => { checks.push({ name, ok: Boolean(ok), seen }); console.log(`${ok ? 'ок    ' : 'ОШИБКА'} ${name}  ${JSON.stringify(seen)}`); };
/** Сбой одного раздела не отменяет остальные и уборку. */
const PARTS = ['limit', 'app', 'why', 'chat', 'access', 'rate', 'watch']; const only = process.argv.slice(2); if (only.some((x) => !PARTS.includes(x))) throw new Error(`разделы: ${PARTS.join(', ')}`);
const part = async (key, name, go) => { if (only.length && key && !only.includes(key)) return; try { await go(); } catch (e) { check(name, false, { error: e.message }); } };
const until = async (go, ready, ms, every = 1000) => { const end = Date.now() + ms; for (;;) { const r = await go(); if (ready(r) || Date.now() > end) return r; await wait(every); } };
const pick = (w) => w && { after: w.after, ready: w.ready, way: w.way ?? null, total: w.total };
const day = (n) => `2001-01-0${n}`; const days = [1, 2, 3, 4, 5, 6, 7, 8].map(day); const started = new Date().toISOString();
const near = (total, s) => total >= s * 1000 - 1000 && total < s * 1000 + 15000;
const TEXT = 'Проверка доставки: используйте `sendPhoto` [1].';

// Задачи из очереди выполняет выложенный код, а run и прямые вызовы обработчиков локальный. Без совпадения итог ни о чём не говорит
const lf = (text) => text.replaceAll('\r\n', '\n').trim(); const cloud = (await getFiles(token)).canonical_modules; const names = Object.keys(sources).filter((name) => name !== 'tasks/check');
const differ = [...new Set([...names, ...Object.keys(cloud)])].filter((name) => lf(cloud[name] ?? '') !== lf(sources[name] ?? ''));
if (differ.length) throw new Error(`выложенный код отличается от локального: ${differ.join(', ')}. Сначала npx tgcloud push`);
check('выложенный код совпадает с локальным', true, { modules: names.length });

await run('clean', { ids: [], days, tag });
if (!only.length || ['chat', 'rate', 'watch'].some((x) => only.includes(x))) await run('hello', { text: 'Проверка платформы: ниже появятся тестовые сообщения, отвечать на них не нужно.' });

// Долгие сценарии ставим первыми, проверяем в конце
const broken = newId(); const ready = newId(); const second = newId(); const app = newId();
await part('watch', 'постановка сторожей', async () => {
  await run('seed', { id: broken, channel: 'chat', watch: [45] }); // задача оборвалась до ответа
  await run('seed', { id: ready, channel: 'chat', watch: [45], text: TEXT }); // ответ записан, доставка оборвалась
  await run('seed', { id: second, channel: 'chat', watch: [300], text: TEXT }); // то же, и первый сторож потерян
  await run('seed', { id: app, channel: 'app', watch: [45] });
});
const seeded = Date.now();

await part('limit', 'дневной лимит', async () => {
  const personal = await run('personal', { day: day(1), next: day(2) });
  check('личный лимит: одно место на два запроса, следующие сутки открыты', personal.allowed === 1 && personal.blocked && personal.reset, personal);
  const runs = await Promise.all([1, 2, 3, 4].map(() => run('rush', { day: day(1), n: 5, most: 900 }))); const passed = runs.reduce((s, r) => s + r.passed, 0); const limited = runs.reduce((s, r) => s + r.limited, 0); const { units } = await run('counter', { day: day(1) });
  check('лимит: 20 вопросов по 900 из 4 запусков, прошло 10, счётчик ровно 9000', passed === 10 && limited === 10 && units === 900000, { passed, limited, neurons: units / 100 });
  const s = await run('settle', { day: day(2) });
  check('лимит: резерв 300, после ответа остаётся 15,5', s.held === 30000 && s.known === 1550, { held: s.held, known: s.known });
  check('лимит: при неизвестном расходе резерв остаётся', s.lost === 31550 && !s.lostLimited, { lost: s.lost });
  check('лимит: при отказе Cloudflare по квоте резерв возвращается', s.quota === 31550 && s.quotaLimited, { quota: s.quota });
  const m = await run('midnight', { day: day(3), next: day(4) });
  check('лимит: вызов через полночь отнесён к первым суткам', m.first === 900000 && m.second === 0, { first: m.first, second: m.second });
  check('лимит: старые сутки закрыты, новые открыты', m.closed && m.open && m.after[0] === 900000 && m.after[1] === 100, { closed: m.closed, open: m.open, after: m.after });
  const l = await run('limit', { id: newId(), day: day(5) });
  check('лимит: сервис отдаёт разделы и причину limit, модель не вызвана', l.state === 'failed' && l.reason === 'limit' && l.sources > 0 && l.neurons === null && l.units === 900000, l);
  const c = await until(() => run('stats', { day: day(5) }), (x) => x.failed.limit, 10000); check('счётчики: сбой из-за лимита записан один раз', c.failed.limit === 1 && c.answer === 0, c);
});

await part('app', 'второй канал', async () => {
  const key = `check-${tag}`; const { id } = await run('idOf', { channel: 'app', key }); ids.push(id);
  const before = await run('stats');
  const pair = await Promise.all([run('ask', { key }), run('ask', { key })]); const t0 = Date.now(); // две одинаковые отправки сразу
  check('app: две одновременные отправки с одним ключом дают один вопрос', pair.every((r) => r.id === id) && pair.filter((r) => r.repeated).length === 1, { states: pair.map((r) => r.state), repeated: pair.map((r) => Boolean(r.repeated)) });
  const r = await until(() => run('result', { id }), (x) => !['waiting', 'unknown'].includes(x.state), 30000);
  check('app: ответ готов, текст и источники на месте', r.state === 'answer' && r.text && r.sources.length && r.cited.every((n) => r.sources.some((x) => x.n === n)), { state: r.state, reason: r.reason, method: r.method, sources: r.sources?.length, cited: r.cited, seenAfterMs: Date.now() - t0 });
  const whole = (x) => JSON.stringify([x.id, x.state, x.reason, x.text, x.cited, x.sources, x.method, x.at, x.expires]); // при отказе текста нет, поэтому сравниваем весь итог
  const again = await run('ask', { key }); check('app: повтор после завершения возвращает тот же итог', again.repeated && whole(again) === whole(r), { state: again.state, reason: again.reason, repeated: again.repeated });
  const other = await run('ask', { key, text: 'Как отправить видео?' }); check('app: тот же ключ с другим текстом отклонён', other.state === 'conflict', { state: other.state });
  const byKey = await run('find', { key }); check('app: по ключу находится тот же итог', whole(byKey) === whole(r), { state: byKey.state, reason: byKey.reason });
  const none = await run('find', { key: `${key}-none` }); check('app: незнакомый ключ ничего не создаёт', none.state === 'unknown', { state: none.state });
  const s = await until(() => run('state', { id }), (x) => x.answer, 10000); const started = [...pair, again, other].map((r) => r.started);
  // Считаем задачи этого вопроса, а не общий расход: его меняют и другие вопросы
  check('app: на четыре отправки одна задача ответа, в чат ничего не ушло', started.filter(Boolean).length === 1 && s.answer?.neurons > 0 && !s.msg && !s.delivery && !s.answer.way, { started, neurons: s.answer?.neurons, error: s.answer?.error, total: s.answer?.total });
  // Другие вопросы тоже меняют эти числа, поэтому требуем рост, а не точное значение
  const after = await until(() => run('stats'), (x) => x.asked > before.asked && x.answer > before.answer, 10000);
  check('счётчики: вопрос и ответ попали в сегодняшние сутки', after.asked > before.asked && after.answer > before.answer && after.neurons > before.neurons, { asked: after.asked - before.asked, answer: after.answer - before.answer });
  const stranger = await run('result', { id, stranger: true }); const foreign = newId(); const old = newId(); await run('seed', { id: foreign, channel: 'app', stranger: true }); await run('seed', { id: old, channel: 'app', expired: true });
  const f = await run('result', { id: foreign }); const o = await run('result', { id: old }); const m = await run('result', { id: hex() });
  check('app: посторонний, чужой, истёкший и несуществующий неразличимы', [stranger, f, o, m].every((x) => JSON.stringify(x) === '{"state":"unknown"}'), { stranger: stranger.state, foreign: f, expired: o, missing: m });
});

await part('why', 'разбор поиска', async () => {
  const key = `check-why-${tag}`; const { id } = await run('idOf', { channel: 'app', key }); ids.push(id); const asked = await run('ask', { key, text: 'Как отправить фото через sendPhoto по ссылке?' });
  const early = await run('why', { id }); check('разбор: открывается сразу после вопроса, списки на месте', early.r.state === 'ready' && early.r.method === 'rrf' && early.r.lists.dense?.length === 5 && early.r.lists.rrf?.length === 5, { state: early.r.state, answer: early.r.answer?.state, method: early.r.method });
  await until(() => run('state', { id }), (x) => x.answer, 30000); const seen = []; for (let i = 0; i < 10; i++) seen.push(await run('why', { id })); const { r } = seen[0]; const ms = seen.map((x) => x.ms);
  check('разбор: десять открытий, каждое до 500 мс', seen.every((x) => x.r.state === 'ready') && ms.every((x) => x < 500), { ms, bm25: seen.map((x) => x.r.times?.bm25) });
  check('разбор: список совпал с источниками ответа, тексты и время на месте', r.filled && JSON.stringify(r.sent) === JSON.stringify(asked.sources.map((s) => s.url)) && r.times.total > 0 && r.times.model > 0, { answer: r.answer, times: r.times });
  const foreign = newId(); const old = newId(); await run('seed', { id: foreign, channel: 'app', stranger: true }); await run('seed', { id: old, channel: 'app', expired: true });
  const [s, f, o, m, bad] = [await run('why', { id, stranger: true }), await run('why', { id: foreign }), await run('why', { id: old }), await run('why', { id: hex() }), await run('why', { id: '17' })].map((x) => x.r.state);
  check('разбор: посторонний, чужой, истёкший, несуществующий, неверный', s === 'unknown' && f === 'unknown' && o === 'expired' && m === 'unknown' && bad === 'invalid', { stranger: s, foreign: f, expired: o, missing: m, bad });
});

await part('chat', 'обычный путь чата', async () => {
  const key = `check-${tag}`; const { id } = await run('idOf', { channel: 'chat', key }); ids.push(id); await run('chat', { key });
  const s = await until(() => run('state', { id }), (x) => x.answer && x.first, 30000); const show = await run('shown', { id });
  check('чат: разделы заменены ответом модели, в чате записанный итог', s.ans?.status === 'answer' && s.ans.text?.trim() && s.answer?.status === 'answer' && s.answer.way === 'edit' && show.way === 'same', { status: s.ans?.status, reason: s.ans?.reason, error: s.answer?.error, first: s.first?.total, model: s.answer?.model, total: s.answer?.total, way: s.answer?.way, now: show.way });
  await run('chat', { key }); const t = await run('state', { id }); check('чат: повторное обновление ничего не меняет', s.msg && JSON.stringify([t.ans, t.msg, t.first, t.answer]) === JSON.stringify([s.ans, s.msg, s.first, s.answer]), {});
});

const get = (id) => run('state', { id });
await part('watch', 'сторож через 45 с', async () => {
  await wait(Math.max(0, seeded + 47000 - Date.now()));
  const [b, r, a] = [await until(() => get(broken), (x) => x.watch, 20000), await until(() => get(ready), (x) => x.watch, 20000), await until(() => get(app), (x) => x.watch, 20000)];
  check('сторож 45: обрыв до ответа, вместо обещания показаны разделы', b.ans?.reason === 'interrupted' && b.delivery?.way === 'edit' && near(b.watch.total, 45), { ans: b.ans, watch: pick(b.watch) });
  const show = await run('shown', { id: ready });
  check('сторож 45: записанный ответ доставлен и не изменён', r.ans?.text === TEXT && r.watch?.ready && r.delivery?.way === 'edit' && show.way === 'same', { watch: pick(r.watch), now: show.way });
  check('сторож 45: у app ожидание завершено без отправки', a.ans?.reason === 'interrupted' && !a.delivery && !a.watch.way && near(a.watch.total, 45), { ans: a.ans, watch: pick(a.watch) });
  const done = [await run('late', { id: broken }), await run('late', { id: app })].every((x) => x.done);
  const [b2, a2, now] = [await get(broken), await get(app), await run('shown', { id: broken })];
  check('обработчик ответа, запущенный напрямую после итога: итог прежний, модель не вызвана', done && b2.ans?.reason === 'interrupted' && a2.ans?.reason === 'interrupted' && !b2.answer && !a2.answer && now.way === 'same', { done, now: now.way });
});
// Эти два раздела занимают время, пока ждём вторую проверку сторожа
await part('access', 'режимы доступа', async () => {
  // Та же lib/access.js, но с другим именем записи. Выложенный код не меняется
  const line = "const KEY = 'access';"; const from = sources['lib/access']; if (from.split(line).length !== 2) throw new Error('в lib/access.js не найдено имя записи');
  const copy = { ...sources, 'lib/access': from.replace(line, `const KEY = 'check:access:${tag}';`) }; await run('probe', { tag }, copy);
  const seen = {}; const step = async (name, change) => { const r = await run('access', { tag, ...change }, copy); seen[name] = { ...r, ...(await run('enter', {}, copy)) }; };
  const is = (name, mode, guests, stranger, other) => JSON.stringify(seen[name]) === JSON.stringify({ mode, guests, own: true, stranger, other });
  const accepted = newId(); await run('seed', { id: accepted, channel: 'app', stranger: true, text: TEXT });
  await step('empty', {}); await step('list', { mode: 'list', guest: 'add' }); await step('removed', { guest: 'remove' }); await step('public', { mode: 'public' }); await step('closed', { mode: 'owner' });
  check('доступ: без записи отвечаем только владельцу', is('empty', 'owner', 0, false, false), seen.empty);
  check('доступ: по списку входит только гость, убранный гость не входит сразу', is('list', 'list', 1, true, false) && is('removed', 'list', 0, false, false), { list: seen.list, removed: seen.removed });
  check('доступ: public пускает всех, owner сразу закрывает', is('public', 'public', 0, true, true) && is('closed', 'owner', 0, false, false), { public: seen.public, closed: seen.closed });
  const r = await run('reread', { id: accepted }, copy); check('доступ: после закрытия автор дочитывает ответ и открывает разбор', r.result === 'answer' && r.why === 'ready', r);
  await step('broken', { broken: true }); check('доступ: испорченная запись не открывает бота', is('broken', 'owner', 0, false, false), seen.broken);
});
await part('rate', 'оценка ответа', async () => {
  const hook = await getWebhook(token); check('оценка: Telegram присылает боту нажатия кнопок', hook.in_sync && hook.allowed_updates.includes('callback_query'), { in_sync: hook.in_sync, updates: hook.allowed_updates });
  const at = (d, good, bad) => until(() => run('stats', { day: day(d) }), (x) => x.good === good && x.bad === bad, 10000); const is = (x, good, bad) => x.good === good && x.bad === bad; const two = ({ good, bad }) => ({ good, bad });
  const id = newId(); await run('seed', { id, channel: 'app', text: TEXT, day: day(6) }); const vote = (good, d = 6) => run('rate', { id, good, day: day(d) });
  const pair = await Promise.all([vote(true), vote(true)]); const first = await at(6, 1, 0); check('оценка: два одновременных нажатия считаются одним', pair.every((r) => r.state === 'rated' && r.good) && is(first, 1, 0), { states: pair.map((r) => r.state), ...two(first) });
  await vote(false); const changed = await at(6, 0, 1); check('оценка: смена переносит голос', is(changed, 0, 1), two(changed));
  await run('seed', { id, channel: 'app', text: TEXT, day: day(7) }); await vote(false, 7); const [later, earlier] = [await at(7, 0, 1), await at(6, 0, 1)];
  check('оценка: новый вопрос с прежним ID считается заново, прежние сутки не меняются', is(later, 0, 1) && is(earlier, 0, 1), { new: two(later), old: two(earlier) });

  const [foreign, old, waiting] = [newId(), newId(), newId()]; await Promise.all([run('seed', { id: foreign, channel: 'app', stranger: true, text: TEXT }), run('seed', { id: old, channel: 'app', expired: true, text: TEXT }), run('seed', { id: waiting, channel: 'app' })]);
  const states = (await Promise.all([{ id: waiting, stranger: true }, { id: foreign }, { id: old }, { id: hex() }, { id: waiting }, { id: '17' }].map((x) => run('rate', { good: true, ...x })))).map((r) => r.state);
  check('оценка: посторонний, чужой, истёкший, несуществующий, без ответа, неверный', states.join() === 'unknown,unknown,expired,unknown,unknown,invalid', { states });

  const chat = newId(); await run('seed', { id: chat, channel: 'chat', text: TEXT, day: day(8) }); const shown = await run('shown', { id: chat }); const tap = (good, update) => run('tap', { id: chat, good, update, day: day(8) });
  await tap(true, 1); await tap(false, 3); await tap(true, 2); const now = await at(8, 0, 1); const { way } = await run('marked', { id: chat, good: false });
  check('оценка в чате: отмечена последняя кнопка, запоздавшее нажатие её не меняет', shown.way === 'edit' && is(now, 0, 1) && way === 'same', { ...two(now), shown: shown.way, buttons: way });
});
await part('watch', 'сторож через 300 с', async () => {
  console.log('ждём вторую проверку, около 4 минут'); await wait(Math.max(0, seeded + 303000 - Date.now()));
  const s = await until(() => get(second), (x) => x.watch, 30000); const show = await run('shown', { id: second });
  check('сторож 300: доставил ответ, хотя первой проверки не было', s.ans?.text === TEXT && s.delivery?.way === 'edit' && near(s.watch?.total, 300) && show.way === 'same', { watch: pick(s.watch), now: show.way });
  const { done } = await run('lateWatch', { id: broken, after: 300 }); const b = await get(broken); const now = await run('shown', { id: broken });
  check('обработчик сторожа, запущенный напрямую после доставки, ничего не меняет', done && b.watch?.after === 45 && b.ans?.reason === 'interrupted' && now.way === 'same', { done, watch: pick(b.watch), now: now.way });
});

let cleaned = null; await part(null, 'уборка', async () => { cleaned = await run('clean', { ids, days, tag }); const left = await Promise.all(ids.map(get)); check('тестовые записи удалены', left.every((x) => !x.exists && !x.ans), cleaned); });
fs.appendFileSync(OUT, `${JSON.stringify({ started, finished: new Date().toISOString(), parts: only.length ? only : PARTS, retried, checks })}\n`);
const bad = checks.filter((c) => !c.ok).length; console.log(`${checks.length - bad} из ${checks.length} прошло`); process.exitCode = bad ? 1 : 0;
