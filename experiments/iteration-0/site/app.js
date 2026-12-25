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

/** Группы по parallel запросов: следующая начинается, когда закончилась предыдущая. */
async function series(name, input, count, parallel) {
  const zero = performance.now(); const at = () => Math.round((performance.now() - zero) * 10) / 10;
  const rows = []; let stop = '';
  const one = async (i) => {
    const from = at();
    try { const r = await call(name, input); return [i, from, at(), r.start, r.end]; }
    catch (e) {
      if (e.status === 429 || e.type === 'RATE_LIMITED') stop = 'Платформа ограничила частоту, серия остановлена.';
      if (e.parameters?.code) stop = e.message;
      return [i, from, at(), null, null, `${e.status ?? ''} ${e.type ?? ''} ${e.message}`.slice(0, 120)];
    }
  };
  for (let i = 0; i < count && !stop; i += parallel) {
    rows.push(...await Promise.all(Array.from({ length: Math.min(parallel, count - i) }, (_, k) => one(i + k))));
    $('log').textContent = `Выполнено ${rows.length} из ${count}. Не закрывайте страницу.`;
  }
  const ms = rows.filter((r) => !r[5]).map((r) => r[2] - r[1]).sort((a, b) => a - b);
  const info = { endpoint: name, input, count, parallel, platform: app.platform, version: app.version, stop };
  const text = `Ошибок: ${rows.length - ms.length} из ${rows.length}.` + (ms.length ? ` Половина ответов быстрее ${Math.round(quantile(ms, 0.5))} мс, 95 % быстрее ${Math.round(quantile(ms, 0.95))} мс, самый долгий ${Math.round(ms.at(-1))} мс.` : '');
  $('log').textContent = `${stop} ${text} Сохраняю…`;
  await call('saveSeries', { info, rows });
  $('log').textContent = `${stop} ${text} Сохранено.`.trim();
}

$('open').addEventListener('submit', (e) => { e.preventDefault(); open(Number($('number').value)); scrollTo(0, 0); });
$('series').addEventListener('submit', (e) => { e.preventDefault(); busy(() => series('control', { size: 2000 }, Number($('count').value), Number($('parallel').value))); });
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
