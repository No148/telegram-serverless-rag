const app = window.Telegram?.WebApp;
const $ = (id) => document.getElementById(id);

/** Вопрос пишет пользователь, поэтому весь текст вставляем только через textContent. */
function el(tag, className, ...children) {
  const n = document.createElement(tag); if (className) n.className = className;
  n.append(...children.filter((c) => c != null)); return n;
}
const call = (name, input) => new Promise((resolve, reject) => {
  if (!app?.initData) { reject(new Error('Откройте страницу кнопкой под ответом бота в Telegram.')); return; }
  app.Serverless.call(name, input, (err, result) => (err ? reject(err) : resolve(result)));
});
const reason = (e) => (e.type === 'ENDPOINT_ERROR' || !e.type && !e.status && e.name !== 'ServerlessError' ? e.message : 'Не удалось связаться с ботом. Проверьте интернет и откройте страницу ещё раз.');
const date = (ms) => new Date(ms).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function showRequest(r) {
  const items = r.found.map((f) => el('li', '',
    el('div', 'head', el('h3', '', `${f.place}. ${f.title}`), el('span', 'hint score', `балл ${f.score.toLocaleString('ru-RU')}`)),
    el('p', '', f.text), el('p', 'hint', `Совпали слова: ${f.words.join(', ')}`)));
  $('view').replaceChildren(
    el('p', 'hint', `Запрос №${r.id}, ${date(r.createdAt)}`), el('h1', '', r.question),
    el('h2', '', 'Что нашлось по словам'),
    items.length ? el('ol', '', ...items) : el('p', 'notice', 'Ни одно слово вопроса не встретилось в документации. Добавьте имя метода или код ошибки.'),
    el('p', 'hint', `Разбор доступен до ${date(r.expiresAt)}`));
}
async function open(id) {
  $('view').replaceChildren(el('p', 'hint', 'Загружаю запрос…'));
  try { showRequest(await call('request', { id })); }
  catch (e) { $('view').replaceChildren(el('h1', '', 'Разбор недоступен'), el('p', 'notice', reason(e))); }
}

const buttons = () => document.querySelectorAll('#tools button');
async function busy(work) {
  buttons().forEach((b) => { b.disabled = true; });
  try { await work(); } catch (e) { $('log').textContent = e.message; }
  buttons().forEach((b) => { b.disabled = false; });
}
const quantile = (sorted, q) => sorted[Math.max(0, Math.ceil(sorted.length * q) - 1)];

/** Серию нельзя потерять, поэтому сохранение повторяем с паузой. Сами замеры не повторяем никогда. */
async function save(data) {
  for (let n = 1; ; n++) {
    try { return await call('saveSeries', data); }
    catch (e) {
      if (e.parameters?.code || n === 6) throw new Error(`Серия «${data.info.title}» не сохранилась: ${reason(e)}`);
      await new Promise((r) => setTimeout(r, 1000 * Math.max(3, (e.parameters?.retry_after ?? 0) + 1)));
    }
  }
}
/** Группы по parallel запросов: следующая начинается, когда закончилась предыдущая.
 *  Строка: [номер, начало, конец, начало и конец на платформе, ошибка, верный ли ответ, время частей, длина ответа, версия корпуса, эмбеддинг].
 *  Последнее поле есть только у realAsk: ok, timeout, error или saved. */
async function series({ name, title, input, count, parallel, from = 0 }, tick) {
  const zero = performance.now(); const at = () => Math.round((performance.now() - zero) * 10) / 10;
  const rows = []; let stop = '';
  const one = async (i) => {
    const a = at();
    try { const r = await call(name, { ...input, i }); return [i, a, at(), r.start, r.end, 0, r.right === false ? 0 : 1, r.parts ?? 0, JSON.stringify(r).length, r.ver ?? 0, ...(r.embed ? [r.embed] : [])]; }
    catch (e) {
      if (e.status === 429 || e.type === 'RATE_LIMITED') stop = 'Платформа ограничила частоту, замер остановлен.';
      if (e.parameters?.code) stop = e.message;
      return [i, a, at(), 0, 0, `${e.status ?? ''} ${e.type ?? ''} ${e.message}`.slice(0, 120), 0, 0, 0, 0];
    }
  };
  for (let k = 0; k < count && !stop; k += parallel) {
    const group = await Promise.all(Array.from({ length: Math.min(parallel, count - k) }, (_, j) => one(from + k + j)));
    rows.push(...group); tick(group.length);
  }
  const hidden = document.visibilityState !== 'visible';
  const info = { name, title, input, count, parallel, from, platform: app.platform, version: app.version, stop, hidden, at: new Date().toISOString() };
  const { id } = await save({ info, rows });
  const ms = rows.filter((r) => !r[5]).map((r) => r[2] - r[1]).sort((x, y) => x - y);
  const failed = rows.filter((r) => r[10] === 'timeout' || r[10] === 'error').length;
  const sizes = rows.filter((r) => !r[5]).map((r) => r[8]).sort((x, y) => x - y);
  return { stop, id, bytes: quantile(sizes, 0.5), line: `${title}: ошибок ${rows.length - ms.length} из ${rows.length}, неверных ${rows.filter((r) => !r[5] && !r[6]).length}` + (name === 'realAsk' ? `, сбоев модели ${failed}` : '') + (ms.length ? `, 95 % быстрее ${Math.round(quantile(ms, 0.95))} мс` : '') };
}
async function plan(list) {
  const total = list.reduce((a, s) => a + s.count, 0); let done = 0; const lines = [];
  const show = (tail) => { $('log').textContent = [...lines, tail].join('\n'); };
  $('progress').hidden = false; $('bar').max = total; $('bar').value = 0; show('Замер идёт, не закрывайте страницу.');
  for (const s of list) {
    const input = typeof s.input === 'function' ? s.input() : s.input;
    const r = await series({ ...s, input }, (n) => { done += n; $('bar').value = done; });
    s.after?.(r); lines.push(s.after ? `${r.line}, ${r.id}` : r.line); if (r.stop) { show(r.stop); return; }
    show('Замер идёт, не закрывайте страницу.');
  }
  show('Готово, результаты сохранены.');
}
const SIZE = 2400; // размер ответа контрольного endpoint, как у поиска
const part = (p) => ['search', 'control'].flatMap((name) => [1, 5].map((parallel) => ({
  name, parallel, count: 100, from: (p - 1) * 100, input: name === 'control' ? { size: SIZE } : {},
  title: `${name === 'search' ? 'Поиск' : 'Пустой запрос'}, ${parallel === 1 ? 'по одному' : 'по пять'}`, part: p })));
const extra = [
  { name: 'search', parallel: 10, count: 100, input: {}, title: 'Поиск, по десять' },
  { name: 'search', parallel: 1, count: 100, input: { ver: 10 }, title: 'Поиск по 1000 фрагментов' },
];

// Реальный корпус. Версию не передаём: endpoint сам читает активную. Размер контрольного ответа берём из ответов поиска.
function realPlan() {
  const seen = []; const size = () => ({ size: Math.max(0, Math.round(seen.reduce((a, b) => a + b, 0) / seen.length) - 60) }); // 60 — поля start, end, body
  return ['realSearch', 'control'].flatMap((name) => [1, 5].map((parallel) => ({
    name, parallel, count: 100, input: name === 'control' ? size : {},
    after: (r) => { if (name === 'realSearch' && r.bytes) seen.push(r.bytes); },
    title: `${name === 'control' ? 'Пустой запрос, реальный корпус' : 'Реальный корпус'}, ${parallel === 1 ? 'по одному' : 'по пять'}` })));
}
// Настоящие векторы: 20 вопросов по 5 раз. saved берёт сохранённые векторы вопросов и не вызывает модель.
function askPlan(saved) {
  const seen = []; const size = () => ({ size: Math.max(0, Math.round(seen.reduce((a, b) => a + b, 0) / seen.length) - 60) });
  const kind = saved ? 'Сохранённые векторы' : 'Вопросы'; const names = saved ? ['realAsk'] : ['realAsk', 'control'];
  return names.flatMap((name) => [1, 5].map((parallel) => ({
    name, parallel, count: 100, input: name === 'control' ? size : { saved },
    after: (r) => { if (name === 'realAsk' && r.bytes) seen.push(r.bytes); },
    title: `${name === 'control' ? 'Пустой запрос, вопросы' : kind}, ${parallel === 1 ? 'по одному' : 'по пять'}` })));
}
function showVersions({ active, versions }) {
  $('ready').replaceChildren(...versions.filter((v) => v[4] === 'ready').map(([ver, corpus, n, , , model]) => {
    const b = el('button', '', `${ver === active ? 'Активна' : 'Включить'} ${ver}: ${n} фрагментов, ${corpus}, ${model ? `векторы ${model}` : 'искусственные векторы'}`); b.type = 'button';
    b.addEventListener('click', () => busy(async () => { showVersions(await call('realVersions', { activate: ver })); $('log').textContent = `Активна версия ${ver}.`; }));
    return b;
  }));
  $('log').textContent = active ? `Активна версия ${active}.` : 'Активная версия не выбрана.';
}

$('open').addEventListener('submit', (e) => { e.preventDefault(); open(Number($('number').value)); scrollTo(0, 0); });
document.querySelectorAll('[data-part]').forEach((b) => b.addEventListener('click', () => busy(() => plan(part(Number(b.dataset.part))))));
$('extra').addEventListener('click', () => busy(() => plan(extra)));
$('versions').addEventListener('click', () => busy(async () => showVersions(await call('realVersions', {}))));
$('real').addEventListener('click', () => busy(() => plan(realPlan())));
$('ask').addEventListener('click', () => busy(() => plan(askPlan(false))));
$('askSaved').addEventListener('click', () => busy(() => plan(askPlan(true))));
document.querySelectorAll('[data-limit]').forEach((b) => b.addEventListener('click', () => busy(async () => {
  $('log').textContent = 'Жду, пока платформа оборвёт запуск. Это займёт до 40 секунд.';
  const t = performance.now(); let end;
  try { await call('limits', { kind: b.dataset.limit }); end = 'Платформа не оборвала запуск'; }
  catch (e) { if (e.parameters?.code) throw e; end = 'Запуск оборван'; }
  $('log').textContent = `${end} через ${((performance.now() - t) / 1000).toFixed(1)} с. Отметки сохранены.`;
})));

app?.ready();
const q = new URLSearchParams(location.search).get('q');
if (q) open(Number(q));
else $('view').replaceChildren(el('h1', '', 'Разбор запроса'), el('p', 'notice', 'Задайте боту вопрос и нажмите кнопку под ответом.'));
