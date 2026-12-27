// Итерация 5.1, проба хранилищ. Сравнивает localStorage, DeviceStorage и CloudStorage на настоящем клиенте.
// Идентификатор пользователя в отчёт не попадает, только признак «свой» или «чужой».
const app = window.Telegram?.WebApp;
const $ = (id) => document.getElementById(id);
const uid = String(app?.initDataUnsafe?.user?.id ?? '');
const MARK = 'probe_mark';           // без пользователя в имени: так видно, разделяет ли клиент аккаунты
const LIMIT = 4096; // байт UTF-8 в одном значении: 4096 латинских букв проходят, 4096 русских нет
const env = { platform: app?.platform, version: app?.version, ua: navigator.userAgent };

/** Вызов хранилища. Всегда завершается: ответом, ошибкой или тайм-аутом.
 *  Тайм-аут не значит, что запись пропала: клиент может выполнить её позже. */
let patience = 10000;
function ask(area, method, ...args) {
  return new Promise((resolve) => {
    const t = performance.now(); let done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(timer); resolve({ ...r, ms: Math.round(performance.now() - t) }); };
    const timer = setTimeout(() => end({ err: 'TIMEOUT' }), patience);
    try { app[area][method](...args, (err, value) => end(err ? { err: String(err) } : { value })); }
    catch (e) { end({ err: e.message }); }
  });
}
const cloud = (method, ...args) => ask('CloudStorage', method, ...args);
const device = (method, ...args) => ask('DeviceStorage', method, ...args);
function local(method, ...args) {
  try { return { value: localStorage[method](...args) }; } catch (e) { return { err: e.name }; }
}

const call = (name, input) => new Promise((resolve, reject) => {
  if (!app?.initData) { reject(new Error('Откройте страницу кнопкой из чата с ботом.')); return; }
  app.Serverless.call(name, input, (err, result) => (err ? reject(err) : resolve(result)));
});
const say = (text) => { $('status').textContent = text; };
let last = null;
async function send(step, results) {
  last = { step, at: new Date().toISOString(), env, results };
  $('report').textContent = JSON.stringify(last, null, 1);
  try { await call('probe', { report: last }); return true; } catch { return false; }
}
const sentNote = (ok) => (ok ? '' : '\nОтчёт не отправлен. Откройте «Последний отчёт» и нажмите «Отправить ещё раз».');

// ---- Снимок по частям: указатель публикуем последним ----
const bytes = (text) => new TextEncoder().encode(text).length;
/** Режет строку на части не длиннее size байт, не разрывая символы. */
function split(text, size) {
  const parts = []; let part = ''; let used = 0;
  for (const ch of text) {
    const n = bytes(ch);
    if (used + n > size) { parts.push(part); part = ''; used = 0; }
    part += ch; used += n;
  }
  return [...parts, part];
}
async function saveSnapshot(prefix, id, snapshot, size = LIMIT) {
  const parts = split(JSON.stringify(snapshot), size);
  for (const [n, part] of parts.entries()) {
    const r = await cloud('setItem', `${prefix}_${id}_v1_${n}`, part);
    if (r.err) return { err: r.err, part: n };
  }
  const r = await cloud('setItem', `${prefix}_${id}_index`, JSON.stringify({ v: 1, parts: parts.length }));
  return r.err ? { err: r.err } : { parts: parts.length };
}
async function readSnapshot(prefix, id) {
  const index = await cloud('getItem', `${prefix}_${id}_index`);
  if (index.err) return { err: index.err };
  if (!index.value) return { snapshot: null };
  const { v, parts } = JSON.parse(index.value);
  const keys = Array.from({ length: parts }, (_, n) => `${prefix}_${id}_v${v}_${n}`);
  const r = await cloud('getItems', keys);
  if (r.err) return { err: r.err };
  if (keys.some((k) => !r.value[k])) return { err: 'INCOMPLETE' };
  return { snapshot: JSON.parse(keys.map((k) => r.value[k]).join('')), ms: index.ms + r.ms };
}
const keysOf = async () => { const r = await cloud('getKeys'); if (r.err) throw new Error(`getKeys: ${r.err}`); return r.value; };
/** Удаляет одним вызовом, при отказе частями по 100. */
async function removeAll(keys) {
  if (!keys.length) return { removed: 0 };
  const whole = await cloud('removeItems', keys);
  if (!whole.err) return { removed: keys.length, ms: whole.ms };
  const errors = [];
  for (let i = 0; i < keys.length; i += 100) { const r = await cloud('removeItems', keys.slice(i, i + 100)); if (r.err) errors.push(r.err); }
  return { removed: keys.length, wholeError: whole.err, errors };
}

// ---- Чтение при открытии ----
const age = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? 'меньше минуты назад' : m < 120 ? `${m} мин назад` : `${Math.round(m / 60)} ч назад`; };
const PHASE = { close: 'запись перед закрытием страницы', restart: 'запись перед перезапуском' };
function describe(raw) {
  if (raw.err) return { state: 'error', err: raw.err, ms: raw.ms };
  if (!raw.value) return { state: 'empty', raw: raw.value === null ? 'null' : typeof raw.value === 'string' ? '""' : typeof raw.value, ms: raw.ms };
  try {
    const m = JSON.parse(raw.value);
    return { state: 'found', id: m.id, phase: m.phase, owner: m.uid === uid ? 'own' : 'other', from: m.platform, ageS: Math.round((Date.now() - m.at) / 1000), at: m.at, ms: raw.ms };
  } catch { return { state: 'error', err: 'BAD_VALUE' }; }
}
function line(name, r) {
  const text = r.state === 'error' ? `ошибка ${r.err}` : r.state === 'empty' ? 'пусто'
    : `${PHASE[r.phase] ?? 'запись'}, ${age(r.at)}, ${r.owner === 'own' ? 'ваш аккаунт' : 'ЧУЖОЙ аккаунт'}, ${r.from}`;
  const li = document.createElement('li'); const b = document.createElement('strong');
  b.textContent = name; li.append(b, `: ${text}`); return li;
}
async function readAll() {
  const [l, d, c, day, lang] = await Promise.all([
    Promise.resolve(local('getItem', MARK)), device('getItem', MARK), cloud('getItem', MARK), readSnapshot('day', 'one'), cloud('getItem', 'lang')]);
  const r = { localStorage: describe(l), DeviceStorage: describe(d), CloudStorage: describe(c) };
  const s = day.snapshot;
  const dayR = day.err ? { state: 'error', err: day.err } : !s ? { state: 'empty' }
    : { state: 'found', id: 'day', phase: 'day', owner: s.uid === uid ? 'own' : 'other', from: s.platform, at: s.at, ageS: Math.round((Date.now() - s.at) / 1000), intact: s.answer === sample(), links: s.links?.length };
  $('found').replaceChildren(...Object.entries(r).map(([k, v]) => line(k, v)), line('Снимок из облака', dayR));
  return { ...r, daySnapshot: dayR, lang: lang.err ? { err: lang.err } : lang.value || null };
}

// ---- Шаги ----
const mark = (phase) => JSON.stringify({ id: Math.random().toString(36).slice(2, 8), phase, at: Date.now(), uid, platform: env.platform });
/** Длинный ответ с кодом, кириллицей и эмодзи, примерно 14 тысяч символов. */
const sample = () => Array.from({ length: 60 }, (_, i) => `${i + 1}. Метод sendMessage вернёт ошибку 429 🚦, подождите retry_after секунд 👩‍💻.\n\`\`\`js\nawait api.sendMessage({ chat_id: ${i}, text: "Привет, \\"мир\\" 🎉" });\n\`\`\`\nПодробности в разделе «Making requests» и <b>описании ответа</b> & ошибок.`).join('\n\n');

const steps = {
  // Ничего не ждём: проверяем, переживёт ли запись мгновенное закрытие
  async close() {
    const m = mark('close');
    local('setItem', MARK, m); device('setItem', MARK, m); cloud('setItem', MARK, m);
    app.close(); return null;
  },
  // Размеры и темп как у настоящей истории
  async cloud() {
    const results = {}; const bad = []; const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    const check = (name, ok, extra) => { results[name] = { ok, ...extra }; if (!ok) bad.push(name); };
    const hist = async () => (await keysOf()).filter((k) => /^(hist|fill)_/.test(k));
    patience = 40000;
    try {
      results.leftovers = await removeAll(await hist()); // остатки прошлых запусков
      // Предел в байтах: 2048 русских букв занимают ровно 4096 байт
      results.sizes = {};
      for (const n of [2048, 2049]) { const w = await cloud('setItem', 'probe_size', 'ж'.repeat(n)); results.sizes[`cyr${n}`] = w.err ?? 'ok'; }

      const record = (q, a) => ({ serverId: 'x'.repeat(32), at: Date.now(), question: 'Как отправить фото? '.repeat(50).slice(0, q), text: 'Для фото предел 5 МБ [1]. Возьмите `multipart/form-data` 🎉. '.repeat(40).slice(0, a), cited: [1, 2], star: false,
        links: Array.from({ length: 5 }, (_, n) => ({ n, title: 'InputMediaPhoto', url: 'https://core.telegram.org/bots/api#inputmediaphoto' })) });
      // Обычный ответ помещается в один ключ. Пять сохранений с паузой 3 секунды
      const texts = {}; results.usual = [];
      for (let n = 0; n < 5; n++) {
        say(`Сохраняю обычные ответы: ${n + 1} из 5.`); if (n) await pause(3000);
        const key = `hist_${crypto.randomUUID()}`; const text = JSON.stringify(record(60, 700)); const w = await cloud('setItem', key, text);
        texts[key] = text; results.usual.push(w.err ?? w.ms); results.usualBytes = bytes(text);
      }
      const got = await cloud('getItems', Object.keys(texts));
      check('usualRead', !got.err && Object.entries(texts).every(([k, v]) => got.value[k] === v), { err: got.err, ms: got.ms });

      // Самый длинный возможный ответ: вопрос 1000 знаков и 500 токенов
      const id = crypto.randomUUID(); const big = record(1000, 2000); const w = await saveSnapshot('hist', id, big); const r = await readSnapshot('hist', id);
      check('big', JSON.stringify(r.snapshot) === JSON.stringify(big), { bytes: bytes(JSON.stringify(big)), ...w, readErr: r.err });

      // Подряд без пауз: когда клиент начинает задерживать записи и надолго ли
      results.burst = []; const t = performance.now();
      for (let n = 0; n < 15 && performance.now() - t < 25000; n++) { say(`Пишу подряд: ${n + 1} из 15.`); const b = await cloud('setItem', `fill_${n}`, 'x'); results.burst.push(b.err ?? b.ms); if (b.err) break; }

      say('Удаляю тестовые записи.');
      results.remove = await removeAll(await hist()); await pause(3000);
      check('removed', (await hist()).length === 0);
      await cloud('removeItem', 'probe_size');
      if (!(await readSnapshot('day', 'one')).snapshot) check('daySaved', !(await saveSnapshot('day', 'one', { uid, platform: env.platform, at: Date.now(), answer: sample(), links: [] })).err);
      if (!(await cloud('getItem', 'lang')).value) await cloud('setItem', 'lang', 'ru');
    } finally { patience = 10000; }
    return { results, text: bad.length ? `Не прошли проверки: ${bad.join(', ')}. Отчёт у меня есть, больше ничего не нужно.` : 'Готово, все проверки прошли.' };
  },
  async clean() {
    const results = {}; const mine = (k) => /^(hist|fill)_/.test(k) || k === MARK || k === 'probe_size';
    results.remove = await removeAll((await keysOf()).filter(mine));
    const rest = await keysOf(); results.leftover = rest.filter(mine).length; results.kept = rest.length;
    results.lang = (await cloud('getItem', 'lang')).value || null;
    local('removeItem', MARK); results.localStorage = local('getItem', MARK).value === null ? 'удалено' : 'осталось';
    const d = await device('removeItem', MARK); const dr = await device('getItem', MARK);
    results.DeviceStorage = d.err ?? dr.err ?? (dr.value ? 'осталось' : 'удалено');
    await readAll();
    return { results, text: `История удалена, лишних ключей: ${results.leftover}. Закройте страницу и откройте снова: записи не должны вернуться.` };
  },
};

const buttons = () => document.querySelectorAll('button');
async function run(step) {
  buttons().forEach((b) => { b.disabled = true; }); say('Проверяю…');
  try { const r = await steps[step](); if (r) say(r.text + sentNote(await send(step, r.results))); }
  catch (e) { say(`Шаг прерван: ${e.message}${sentNote(await send(step, { failed: e.message }))}`); }
  buttons().forEach((b) => { b.disabled = false; });
}
document.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => run(b.dataset.step)));
$('resend').addEventListener('click', async () => { if (last) say((await send(last.step, last.results)) ? 'Отчёт отправлен.' : 'Отправить не удалось. Скопируйте текст отчёта.'); });

(async () => {
  app?.ready(); app?.expand?.();
  $('env').textContent = `${env.platform ?? 'не Telegram'}, Mini Apps ${env.version ?? '—'}`;
  if (!uid) { say('Откройте страницу кнопкой из чата с ботом.'); $('found').replaceChildren(); buttons().forEach((b) => { b.disabled = true; }); return; }
  buttons().forEach((b) => { b.disabled = true; });
  const ok = await send('open', await readAll());
  buttons().forEach((b) => { b.disabled = false; });
  if (!ok) say(`Чтение закончено.${sentNote(false)}`);
})();
