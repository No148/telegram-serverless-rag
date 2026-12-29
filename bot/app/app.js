// Mini App: лента отдельных вопросов, история и настройки. Макеты: design/mini-app.
// Вопросы и ответы вставляем только через textContent, адреса ссылок приходят от сервера, а не от модели.
import { METHODS, dropped, excerpt, formula, rows } from './explain.js';
import { createHistory, nameOf } from './history.js';
import { blocks, highlight, preview } from './markup.js';
import { DAY, createPending, createSession } from './session.js';
import { PRIVACY, REPO, TEXT } from './text.js';

const app = window.Telegram?.WebApp; const user = app?.initDataUnsafe?.user; const inside = Boolean(app?.initData && user?.id);
const $ = (id) => document.getElementById(id); const LIMIT = 1000; const PAGE = 20;
const DOCS = 'https://core.telegram.org/';

const state = {
  lang: (user?.language_code ?? navigator.language ?? '').startsWith('ru') ? 'ru' : 'en', keep: true, screen: 'home', closed: false, checking: false, checkFailed: false, offline: navigator.onLine === false, restoring: false, notice: null, fragile: false,
  cards: [],   // { key, at, id?, question, r: ответ сервиса или { state: 'searching' }, saved: null | 'saving' | 'saved' | 'failed' | 'full' | 'removed', name?, star? }
  list: null,  // { items: [{ name, star, record? }], shown, error, loading }
  only: false, record: null, problem: null,
  why: null,   // разбор: { id, from: откуда открыт, tab, r: ответ endpoint, busy, error, open: раскрытые блоки }
  rates: new Map(), // оценки этого запуска: ID вопроса → { good, busy, problem }
  unsynced: false, // выбор «Сохранять историю» сделан здесь, но в облако ещё не записан
};
const t = () => TEXT[state.lang];

// ---- Разметка ----
const PATHS = {
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7', back: 'M20 12H4m7-7-7 7 7 7', retry: 'M3 10a9 9 0 1 1 1 7M3 4v6h6', settings: 'M3 7h4m4 0h10M3 17h10m4 0h4M7 5h4v4H7zM13 15h4v4h-4z',
  spinner: 'M21 12a9 9 0 1 1-9-9', clock: 'M12 3a9 9 0 1 0 .01 0M12 7v5l3 2', offline: 'M3 3l18 18M2 9q2-2 5-2m3-1q7-1 12 3M5 13q3-3 7-2m4 1 3 1M9 17q3-2 6 0m-3 3h.1', alert: 'M10 5q2-4 4 0l8 14q1 2-2 2H4q-3 0-2-2zM12 10v4m0 3v.1',
  history: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2', send: 'M12 20V4m-7 7 7-7 7 7', info: 'M12 3a9 9 0 1 0 .01 0M12 11v5m0-9v.3', file: 'M14 3H7q-2 0-2 2v14q0 2 2 2h10q2 0 2-2V8zM14 3v5h5',
  swap: 'M3 8h17l-4-4M21 16H4l4 4', open: 'M5 19 19 5M8 5h11v11', edit: 'm4 16 12-12q1-1 2 0l2 2q1 1 0 2L8 20l-5 1zM14 6l4 4', good: 'M7 11v9H4v-9zM7 11l4-8q3 0 2.5 4l-.5 3h6q2.5 0 2 2.5l-1.5 6q-.5 1.5-2 1.5H7', bad: 'M7 13V4H4v9zM7 13l4 8q3 0 2.5-4l-.5-3h6q2.5 0 2-2.5l-1.5-6q-.5-1.5-2-1.5H7',
  star: 'm12 2 3.1 6.5 7 1-5.1 5 1.2 7-6.2-3.4-6.2 3.4 1.2-7-5.1-5 7-1z',
};
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); const path = document.createElementNS(ns, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); path.setAttribute('d', PATHS[name]); svg.append(path); return svg;
}
/** el('button.send', { onclick, 'aria-label': … }, дети). */
function el(tag, props, ...children) {
  const [name, ...classes] = tag.split('.'); const n = document.createElement(name); if (classes.length) n.className = classes.join(' '); if (name === 'button') n.type = 'button';
  for (const [k, v] of Object.entries(props ?? {})) if (k.startsWith('on')) n[k] = v; else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  n.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false)); return n;
}
const button = (label, onclick, svg, more = '') => el(`button${more}`, { onclick }, svg && icon(svg), label);
const notice = (text, kind = 'info') => el(`div.notice.${kind}`, null, icon(kind), el('span', null, text));
/** Длинным именам методов подсказываем места переноса. */
const breakable = (text) => text.replace(/([a-z0-9_])(?=[A-Z])/g, '$1\u0000').split('\u0000').flatMap((x, i) => (i && text.length > 20 ? [el('wbr'), x] : [x]));
const outside = (url) => ({ href: url, target: '_blank', rel: 'noopener', onclick: (e) => { if (inside && app.openLink) { e.preventDefault(); app.openLink(url); } } });
function link(source, className, ...children) {
  const safe = typeof source.url === 'string' && source.url.startsWith(DOCS) ? source.url : DOCS;
  return el(`a.${className}`, { ...outside(safe), 'aria-label': className === 'cite' ? `${t().source} ${source.n}, ${source.title}` : null }, children);
}
const spans = (list, sources) => list.map((x) => ('code' in x ? el('code', null, breakable(x.code)) : 'bold' in x ? el('strong', null, spans(x.bold, sources)) : 'cite' in x ? cite(x.cite, sources) : x.text.replace(/(\d) (?=(?:[КМГ]Б|[KMG]B)(?![\p{L}\d]))/gu, '$1\u00a0')));
const cite = (n, sources) => { const s = sources.find((x) => x.n === n); return s ? link(s, 'cite', `[${n}]`) : `[${n}]`; };
const lines = (rows, sources) => rows.flatMap((row, i) => [i ? el('br') : null, spans(row, sources)]);
const reply = (text, sources, lang) => el('div.reply', { lang }, blocks(text).map((b) => (b.pre !== undefined ? el('pre', { tabindex: 0 }, highlight(b.pre).map((x) => (x.kind ? el(x.kind === 'key' ? 'b' : 'i', null, x.text) : x.text)))
  : b.list ? el('ul', null, b.list.map((row) => el('li', null, spans(row, sources)))) : el('p', null, lines(b.p, sources)))));
const sections = (heading, list) => [el('h2', null, heading), list.map((s) => link(s, 'source', el('span', null, `[${s.n}]`), el('span', { lang: 'en' }, breakable(s.title)), icon('open')))];
const localReset = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toLocaleTimeString(state.lang === 'ru' ? 'ru-RU' : 'en-GB', { hour: '2-digit', minute: '2-digit' }); };
const date = (at) => new Date(at).toLocaleString(state.lang === 'ru' ? 'ru-RU' : 'en-US', { day: 'numeric', month: state.lang === 'ru' ? 'long' : 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** Содержимое карточки по ответу сервиса или снимку из истории. */
function outcome(r, card) {
  const s = r.sources ?? []; const used = s.filter((x) => r.cited?.includes(x.n)); const words = r.method === 'bm25' && s.length ? notice(t().words) : null; const doubt = r.unknown?.length ? notice(t().unknown(r.unknown.join(', ')), 'alert') : null;
  switch (r.state) {
    case 'searching': return notice(t().searching, 'spinner');
    case 'waiting': return [s.length ? notice(t().waiting, 'spinner') : notice(t().searching, 'spinner'), words, s.length ? sections(t().found, s) : null];
    case 'answer': return [words, reply(r.text, s, r.lang), doubt, used.length ? sections(t().sources, used) : [notice(t().uncited, 'alert'), sections(t().found, s)]];
    case 'refusal': return [words, reply(r.text, s, r.lang), doubt, sections(t().near, s)];
    case 'empty': return el('div.reply', null, el('p', null, t().empty));
    case 'late': return [notice(t().late), button(t().check, () => recheck(card), 'retry'), s.length ? sections(t().found, s) : null];
    case 'unsent': return [notice(t().unsent, 'alert'), button(t().again, () => submit(card), 'retry')];
    case 'missing': return notice(t().missing, 'alert');
    case 'failed':
      if (r.reason === 'personal') return notice(t().personal(localReset()), 'clock');
      if (s.length) return [r.reason === 'limit' ? notice(t().limit(localReset()), 'clock') : notice(t().failed, 'alert'), words, sections(t().found, s)];
    // без разделов: поиск сломался. Новая отправка получает новый ключ
    default: return [notice(t().broken, 'alert'), button(t().again, () => submit(renew(card)), 'retry')];
  }
}
/** Оценка ответа. Через сутки сервер её уже не примет, поэтому у старых записей истории кнопок нет. */
function rating(r) {
  if (!r.id || !['answer', 'refusal'].includes(r.state) || Date.now() - r.at >= DAY) return null;
  const { good, problem } = state.rates.get(r.id) ?? {}; const one = (value, name) => el('button', { 'aria-pressed': String(good === value), onclick: () => rate(r.id, value) }, icon(name), t()[name]);
  return [el('div.rate', { role: 'group', 'aria-label': t().rate }, one(true, 'good'), one(false, 'bad')), problem && notice(t()[problem], 'alert')];
}
async function rate(id, good) {
  const was = state.rates.get(id) ?? {}; if (was.busy || was.good === good) return;
  const put = (mark) => { state.rates.set(id, mark); state.cards.forEach((c) => { if (c.r.id === id) drawCard(c); }); if (state.screen === 'record') draw(); };
  put({ good, busy: true }); const r = await call('rate', { id, good }).catch(() => null);
  put(r?.state === 'rated' ? { good } : r ? { good: was.good, problem: 'rateClosed' } : { problem: 'rateFailed' }); // без ответа неизвестно, какая оценка на сервере: не выбрана ни одна, нажать можно любую
}
/** Кнопка разбора под источниками. У пустой выдачи и у вопроса, который не дошёл до сервера, разбирать нечего. */
const result = (r, card) => el('div.result', null, outcome(r, card), r.id && r.sources?.length ? button(t().why, () => openWhy(r), 'info', '.why') : null, rating(r));
const starButton = (on, onclick) => el('button.star', { 'aria-label': on ? t().unstar : t().star, 'aria-pressed': String(on), onclick }, icon('star'));
function cardView(card) {
  const live = ['searching', 'waiting'].includes(card.r.state);
  return el('article', { 'data-state': card.r.state }, el('header', null, t().question, el('p', null, card.question)), result(card.r, card),
    card.saved === 'failed' ? [notice(t().unsaved, 'alert'), el('div.options', null, button(t().retry, () => store(card)))] : null,
    card.saved === 'full' ? [notice(t().full, 'alert'), el('div.options', null, button(t().openHistory, () => go('history')), button(t().retry, () => store(card)))] : null,
    card.starFailed ? notice(t().starFailed, 'alert') : null,
    live ? null : el('footer', null, button(t().edit, () => edit(card.question), 'edit'), card.saved === 'saved' ? starButton(card.star, () => toggleStar(card)) : null));
}

// ---- Главный экран. Поле ввода не пересоздаём: черновик и фокус остаются на месте ----
const busy = () => state.restoring || state.cards.some((c) => ['searching', 'waiting'].includes(c.r.state));
const locked = () => !inside || state.closed;
function syncField() {
  const text = $('text').value; const long = [...text.trim()].length > LIMIT;
  $('error').hidden = !long; $('error').textContent = long ? t().tooLong : ''; $('text').disabled = locked();
  $('send').disabled = locked() || state.offline || busy() || long || !text.trim();
}
function drawHome() {
  const feed = state.cards.length > 0 || state.restoring; const x = t();
  $('title').textContent = x.title; $('intro').textContent = x.intro; document.querySelector('.intro').hidden = feed; $('composer').classList.toggle('next', feed);
  const label = feed ? x.next : x.ask; $('text').placeholder = label; $('text').setAttribute('aria-label', label); $('send').setAttribute('aria-label', x.send); if (!$('send').firstChild) $('send').append(icon('send'));
  $('note').hidden = !feed || state.closed; $('note').textContent = busy() ? x.busy + (state.fragile ? `. ${x.fragile}` : '') : x.alone;
  $('notices').replaceChildren(...[state.offline && notice(x.offline, 'offline'), state.restoring && notice(x.restoring, 'spinner'), state.notice && notice(x[state.notice])].filter(Boolean));
  $('first').hidden = feed && !state.closed; // сообщение о закрытом доступе нужно и под лентой, рядом с полем
  $('first').replaceChildren(...(!inside ? [notice(x.outside, 'alert')] : state.closed ? [el('div', { role: 'alert' }, notice(state.checkFailed ? x.recheckFailed : x.closed, 'alert')), button(x.recheck, checkAccess, state.checking ? 'spinner' : 'retry', state.checking ? '.spinner' : '')] : [
    el('aside', null, icon('info'), el('span', null, x.warning)), el('aside', null, icon('clock'), el('span', null, x.rules)),
    ...(state.keep ? [el('aside', null, icon('history'), el('span', null, x.storing))] : []),
    el('h2', null, x.examples), el('div.list', null, x.example.map((q, i) => button(el('span', null, q), () => fill(q), ['file', 'clock', 'swap'][i]))),
    el('div.about-bot', null, x.docs, el('div', null, el('a', outside(REPO), x.code), el('a', outside(PRIVACY), x.privacy)))]));
  syncField();
}
const tall = (node) => node.getBoundingClientRect().height; // точнее offsetHeight, который округляет
const calm = matchMedia('(prefers-reduced-motion: reduce)');
/** Плавно сжимает карточку от прежней высоты до содержимого. Если содержимое выше, высота меняется сразу. */
function shrink(node, from) {
  node.style.minHeight = ''; const to = tall(node);
  if (from > to && !calm.matches) node.animate([{ height: `${from}px` }, { height: `${to}px` }], { duration: 250, easing: 'ease-out' });
}
const typing = () => document.activeElement === $('text') && $('text').value.trim() !== '';
/** Меняет одну карточку на месте. Если человек печатает ниже, поле не уезжает из-под пальцев: высоту ожидания оставляем, пока он не закончит. */
function drawCard(card) {
  const anchor = document.activeElement === $('text') ? $('text') : null; const before = anchor?.getBoundingClientRect().top;
  const next = cardView(card); const old = card.node?.isConnected ? card.node : null;
  const from = old && (old.dataset.state === 'waiting' || old.style.minHeight || old.getAnimations().length) ? tall(old) : 0; // карточку могут перерисовать и посреди сжатия
  if (old) old.replaceWith(next); else $('feed').append(next);
  if (from) { if (typing()) next.style.minHeight = `${from}px`; else shrink(next, from); }
  card.node = next; drawHome(); if (anchor) scrollBy(0, anchor.getBoundingClientRect().top - before);
}
/** Открыт ли доступ. Черновик и лента остаются. Не ответили: прежнее состояние не меняем. */
async function checkAccess() {
  if (state.checking) return; state.checking = true; state.checkFailed = false; drawHome();
  const r = await call('result', {}).catch(() => null); state.checking = false; state.checkFailed = !r; if (r) state.closed = r.state === 'closed'; drawHome();
}
function fill(text) { $('text').value = text; syncField(); $('text').focus(); }
function edit(text) { go('home'); fill(text); $('composer').scrollIntoView({ block: 'nearest' }); }

// ---- Вопросы ----
const call = (name, input) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('TIMEOUT')), 15000); // у fetch в скрипте Telegram срока нет
  app.Serverless.call(name, input, (error, result) => { clearTimeout(timer); if (error) reject(error); else resolve(result); });
});
/** Пауза между чтениями. Пока приложение свёрнуто, стоит. После возврата заканчивается сразу. */
const wait = (ms) => new Promise((resolve) => {
  let timer; const done = () => { clearTimeout(timer); document.removeEventListener('visibilitychange', change); resolve(); };
  const change = () => { if (document.hidden) clearTimeout(timer); else done(); };
  document.addEventListener('visibilitychange', change); if (!document.hidden) timer = setTimeout(done, ms);
});
const memory = (() => { try { return window.localStorage; } catch { return { getItem: () => null, setItem() { throw new Error('нет'); }, removeItem() {} }; } })();
const pending = createPending({ storage: memory, user: user?.id, now: Date.now });
const session = createSession({ call, wait, now: Date.now, remember: (p) => pending.put(p) });
const renew = (card) => { pending.drop(card.key); card.key = crypto.randomUUID(); delete card.id; delete card.done; return card; };

async function submit(card) {
  if (busy() || locked()) return;
  card.at = Date.now(); state.notice = null; state.fragile = !pending.put(card); // запись на устройстве раньше сети
  card.r = { state: 'searching' }; if (!state.cards.includes(card)) state.cards.push(card); drawCard(card);
  finish(card, await session.send(card, { text: card.question, ui: state.lang }, (r) => show(card, r)));
}
/** Перерисовываем, только если изменилось то, что видно. */
function show(card, r) { const same = card.r.state === r.state && (card.r.sources?.length ?? 0) === (r.sources?.length ?? 0); card.r = r; if (!same) drawCard(card); }
function finish(card, r) {
  if (r.question) card.question = r.question; card.r = r;
  if (r.state === 'closed') { pending.drop(card.key); state.closed = true; state.cards = state.cards.filter((c) => c !== card); card.node?.remove(); if (!$('text').value) $('text').value = card.question; drawHome(); $('first').scrollIntoView({ block: 'nearest' }); return; }
  drawCard(card);
  if (['late', 'unsent'].includes(r.state)) return; // запись остаётся: ответ ещё может найтись
  if (state.keep && ['answer', 'refusal', 'empty'].includes(r.state)) store(card); else pending.drop(card.key);
}
async function recheck(card) { card.r = { ...card.r, state: 'waiting' }; drawCard(card); finish(card, await session.check(card)); }

/** После повторного открытия только читаем. Текст вопроса возвращает сервер, на устройстве его нет. */
async function restore() {
  const { live, expired } = pending.list(); if (!live.length) { if (expired) { state.notice = 'expired'; drawHome(); } return; }
  state.restoring = true; drawHome();
  for (const p of live) {
    if (state.cards.some((c) => c.key === p.key)) continue; // этот вопрос задан только что
    const card = { ...p, question: null, saved: null }; const reveal = (r) => { if (!r.question) return; if (!card.question) { card.question = r.question; card.r = r; state.cards.push(card); drawCard(card); } else show(card, r); };
    const r = await session.follow(card, reveal);
    if (p.done && !pending.has(p.key)) continue; // пока читали, историю очистили
    if (r.question || card.question) { if (!card.question) { card.question = r.question; state.cards.push(card); } finish(card, r); } else if (r.state === 'missing') { pending.drop(p.key); state.notice = 'missing'; } else if (r.state === 'closed') { state.closed = true; break; }
  }
  state.restoring = false; drawHome();
}

// ---- История ----
const cloud = createHistory({ cloud: (method, ...args) => app.CloudStorage[method](...args) });
let cleared = 0; // сколько раз очищали историю: сохранение, начатое раньше очистки, отменяется
async function store(card) {
  const turn = cleared; card.saved = 'saving'; card.done = true; pending.put(card);
  const { id, at, question, state: kind, text, cited, unknown, sources, lang, method } = card.r; const used = kind === 'answer' && cited.length ? sources.filter((s) => cited.includes(s.n)) : sources;
  try {
    await ready(); // пока не знаем настройку, не сохраняем: историю могли отключить на другом устройстве
    if (turn !== cleared || !state.keep) { card.saved = turn !== cleared ? 'removed' : null; pending.drop(card.key); drawCard(card); return; }
    card.name = await cloud.save({ id, at, question, state: kind, text, cited, ...(unknown && { unknown }), sources: used, lang, method }); card.saved = 'saved'; card.star ??= false; pending.drop(card.key); addToList({ name: card.name, star: card.star, record: { id, at, question, state: kind, text, cited, ...(unknown && { unknown }), sources: used, lang, method } });
  } catch (e) { card.saved = e.code === 'FULL' ? 'full' : 'failed'; } // ключ остаётся: после следующего открытия сохраним ещё раз
  drawCard(card);
}
async function toggleStar(item) {
  const on = !item.star; const twins = [item, ...state.cards, ...(state.list?.items ?? [])].filter((x, i, all) => x.name === item.name && all.indexOf(x) === i); const paint = () => { twins.forEach((x) => { if (x.node) drawCard(x); }); if (state.screen !== 'home') draw(); };
  twins.forEach((x) => { x.star = on; x.starFailed = false; }); paint();
  try { await cloud.star(item.name, on); } catch { twins.forEach((x) => { x.star = !on; x.starFailed = true; }); paint(); }
}
async function openList() {
  const list = state.list ??= { items: null, added: [] }; if (list.items || list.loading) return; list.error = false; list.loading = true; draw();
  try { const items = await cloud.list(); merge(items, list.added); list.items = items; await loadMore(list, false); } catch { list.items = null; list.error = true; }
  list.loading = false; if (state.screen === 'history') draw();
}
const merge = (items, added) => { items.push(...added.filter((a) => !items.some((x) => x.name === a.name))); items.sort((a, b) => (a.name < b.name ? 1 : -1)); };
/** Ответ пришёл, пока история открыта: добавляем его в список, не перечитывая облако и не сбивая вкладку. */
function addToList(item) {
  const list = state.list; if (!list) return; if (list.items) merge(list.items, [item]); else list.added.push(item);
  if (state.screen === 'history') draw();
}
const visible = (list) => list.items.filter((x) => !state.only || x.star);
/** Дочитывает следующие снимки выбранной вкладки. */
async function loadMore(list, more = true) {
  const rows = visible(list); const field = state.only ? 'stars' : 'all'; list[field] = Math.max(PAGE, (list[field] ?? 0) + (more ? PAGE : 0));
  const need = rows.slice(0, list[field]).filter((x) => x.record === undefined); const got = await cloud.read(need.map((x) => x.name)); need.forEach((x, i) => { x.record = got[i]; });
}
const guard = async (work) => { try { await work(); } catch { state.problem = 'unread'; } draw(); };

function drawHistory() {
  const x = t(); const list = state.list ?? {}; const rows = list.items ? visible(list) : []; const shown = rows.slice(0, list[state.only ? 'stars' : 'all'] ?? PAGE);
  const tab = (only, label) => button(label, () => { state.only = only; state.problem = null; draw(); if (state.list?.items) guard(() => loadMore(state.list, false)); else openList(); }); const tabs = [tab(false, x.all), tab(true, x.favorites)]; tabs.forEach((b, i) => b.setAttribute('aria-pressed', String(state.only === Boolean(i))));
  const ready = shown.filter((i) => i.record);
  $('history').replaceChildren(el('div.title', null, el('h1', null, x.history), el('button', { 'aria-label': x.settings, onclick: () => go('settings') }, icon('settings'))), el('div.tabs', null, tabs),
    ...[state.problem && notice(x[state.problem], 'alert'), list.error && [notice(x.unread, 'alert'), button(x.retry, openList, 'retry')],
      !list.items && !list.error && notice(x.loading, 'spinner'),
      list.items && !rows.length && el('div.blank', null, icon(state.only ? 'star' : 'history'), el('h2', null, state.only ? x.noFavorites : x.noHistory), el('p', null, state.only ? x.noFavoritesHelp : x.noHistoryHelp)),
      ready.length > 0 && el('div.list.records', null, ready.map((i) => el('button', { onclick: () => { state.record = i; go('record'); } }, el('small', null, date(i.record.at), i.star && icon('star')), el('strong', null, i.record.question), el('span', { lang: i.record.state === 'empty' ? null : i.record.lang }, i.record.state === 'empty' ? x.empty : preview(i.record.text))))),
      shown.some((i) => i.record === undefined) && notice(x.loading, 'spinner'),
      rows.length > shown.length && button(x.more, () => guard(() => loadMore(state.list)), null, '.wide'),
      list.items?.length > 0 && !state.only && button(x.clear, clearAll, 'trash', '.danger.wide')].flat().filter(Boolean));
}
function drawRecord() {
  const item = state.record; const r = item.record;
  $('record').replaceChildren(...[state.problem && notice(t()[state.problem], 'alert'), item.starFailed && notice(t().starFailed, 'alert'), el('article', null, el('header', null, date(r.at), el('p', null, r.question)), result(r),
    el('footer', null, el('div.actions', null, button(t().edit, () => edit(r.question), 'edit'), button(t().remove, () => removeOne(item), 'trash', '.danger')), starButton(item.star, () => toggleStar(item))))].filter(Boolean));
}
function drawSettings() {
  const x = t();
  $('settings').replaceChildren(...[el('h1', null, x.settings), el('button.toggle', { role: 'switch', 'aria-checked': String(state.keep), onclick: () => setKeep(!state.keep) }, x.keep, el('span')),
    state.problem && notice(x[state.problem], 'alert'), el('aside', null, icon('info'), el('span', null, x.cloud)), el('aside', null, state.keep ? x.keepOn : x.keepOff), button(x.clear, clearAll, 'trash', '.danger.wide')].filter(Boolean));
}
async function setKeep(on) {
  state.keep = on; state.problem = null; state.unsynced = true; recall({ history: on ? 'on' : 'off', unsynced: true }); draw(); drawHome();
  try { await pushKeep(); } catch { state.problem = 'keepFailed'; draw(); }
}
async function pushKeep() { const on = state.keep; await cloud.set('history', on ? 'on' : 'off'); if (state.keep === on) { state.unsynced = false; recall({ unsynced: false }); } }
function confirm(title, info, yes) {
  const d = $('dialog'); $('dialogTitle').textContent = title; $('dialogInfo').textContent = info; $('dialogCancel').textContent = t().cancel; $('dialogYes').textContent = yes; d.showModal();
  return new Promise((resolve) => { const end = (answer) => { d.close(); resolve(answer); }; $('dialogYes').onclick = () => end(true); $('dialogCancel').onclick = () => end(false); d.oncancel = (e) => { e.preventDefault(); end(false); }; });
}
/** Ответы в ленте остаются на экране, но записями истории больше не считаются. */
const forget = (match) => state.cards.forEach((c) => { if (c.saved === 'saved' && match(c.name)) { c.saved = 'removed'; c.star = false; drawCard(c); } });
async function removeOne(item) {
  if (!(await confirm(t().removeAsk, t().removeInfo, t().remove))) return; state.problem = null;
  const id = item.record.id; pending.dropAll((p) => p.done && p.id === id); state.cards.forEach((c) => { if (c.done && c.id === id && c.saved !== 'saved') { c.saved = 'removed'; drawCard(c); } }); // сохранение могло зависнуть, а запись всё же появиться
  try { await cloud.remove(item.name); forget((n) => n === item.name); if (state.list?.items) state.list.items = state.list.items.filter((x) => x.name !== item.name); state.record = null; go('history'); }
  catch { state.problem = 'removeFailed'; draw(); }
}
async function clearAll() {
  if (!(await confirm(t().clearAsk, t().clearInfo, t().clearDo))) return; state.problem = null;
  // Готовые, но не сохранённые ответы отменяем вместе с историей. Вопросы, на которые ответа ещё нет, продолжаем ждать
  cleared++; pending.dropAll((p) => p.done); const done = state.cards.filter((c) => c.done && c.saved !== 'saved');
  const settle = () => done.forEach((c) => { if (c.saved !== 'saved') { c.saved = 'removed'; drawCard(c); } });
  try { await cloud.clear(); settle(); forget(() => true); state.list = null; if (state.screen === 'history') openList(); else draw(); }
  catch { settle(); state.list = null; state.problem = 'removeFailed'; if (state.screen === 'history') openList(); else draw(); }
}

// ---- Разбор поиска ----
/** Снимок из истории живёт дольше разбора, поэтому срок своего вопроса проверяем сами: через неделю сервер его уже не узнает. */
function openWhy({ id, at }) {
  state.why = { id, from: state.screen, tab: null, r: at && Date.now() - at >= DAY ? { state: 'expired' } : null, busy: false, error: false, open: new Set() };
  go('explain'); if (!state.why.r) loadWhy(state.why);
}
async function loadWhy(w) {
  if (w.busy) return; w.busy = true; w.error = false; const paint = () => { if (state.why === w && state.screen === 'explain') draw(); }; paint();
  try { w.r = await call('explain', { id: w.id }); w.tab ??= w.r.method; } catch { w.error = true; }
  w.busy = false; paint();
}
/** Раскрытые блоки помним: экран перерисовывается при смене вкладки и языка. */
const more = (w, key, label, ...children) => el('details', { open: w.open.has(key), ontoggle: (e) => { w.open[e.target.open ? 'add' : 'delete'](key); } }, el('summary', null, label), children);
function hitView(w, { s, place, change }) {
  const x = t(); const { r, tab } = w; const own = tab === r.method; const known = ['answer', 'refusal'].includes(r.answer.state); const cited = r.answer.cited.includes(s.n);
  const others = own && r.lists.bm25.length && r.lists.rrf ? METHODS.filter((m) => m !== r.method).map((m) => x.place(m, s[m]?.place, r.depth)).join(' · ') : null;
  return el('article.hit', null, link(s, 'source', el('span', null, `${place}.`), el('span', { lang: 'en' }, breakable(s.title)), icon('open')),
    el('p.marks', null, cited ? el('strong', null, x.cited(s.n)) : s.n ? (known ? x.sent : x.picked) : x.notSent, change && [el('br'), x.change[change.kind](change.was, r.depth)], others && [el('br'), others[0].toUpperCase() + others.slice(1)]),
    el('p.excerpt', { lang: 'en' }, excerpt(s.text)), more(w, `text ${s.section}`, s.n ? x.fullSent : x.fullText, el('div.full', { lang: 'en' }, s.text)),
    s.rrf && more(w, `score ${s.section}`, x.score, el('p', null, el('code', null, formula(s, r.k, state.lang))), el('p', null, `${['dense', 'bm25'].map((m) => x.place(m, s[m]?.place, r.depth)).join(', ').replace(/^./, (c) => c.toUpperCase())}. ${x.scoreInfo}`)));
}
function drawWhy() {
  const x = t(); const w = state.why; const { r, tab } = w; const heading = el('h1', null, x.why); const problem = r && { invalid: x.whyInvalid, expired: x.whyExpired, unknown: x.whyUnknown }[r.state];
  const failed = w.error && [notice(x.whyFailed, 'alert'), button(x.retry, () => loadWhy(w), 'retry')];
  if (r?.state !== 'ready') return void $('explain').replaceChildren(...[heading, problem ? notice(problem, 'alert') : failed || notice(x.whyLoading, 'spinner')].flat());
  const { answer, lists, times } = r; const verdict = answer.state === 'answer' && answer.cited.length ? x.usedIn([...answer.cited].sort((a, b) => a - b)) : x.verdict[answer.reason === 'limit' ? 'limit' : answer.state];
  const tabs = METHODS.map((m) => el('button', { 'aria-pressed': String(m === tab), disabled: !lists[m], onclick: () => { w.tab = m; draw(); } }, x.tab[m], m === r.method && el('span', null, '✓')));
  const gone = tab === r.method ? [] : dropped(r, tab); const time = (names, labels) => names.filter((n) => times[n] !== null).map((n) => el('div', null, el('dt', null, labels[n]), el('dd', null, x.ms(times[n]))));
  $('explain').replaceChildren(...[heading, el('article', null, el('header', null, x.question, el('p', null, r.question)), el('p.verdict', null, `${x.by[r.method]} ${verdict}`), !lists.rrf && notice(x.noCompare, 'alert'), failed,
    answer.state === 'waiting' && button(x.refresh, () => loadWhy(w), w.busy ? 'spinner' : 'retry', w.busy ? '.spinner' : '')),
  el('div.tabs', null, tabs), el('p.about', null, x.about[tab], ' ', tab === r.method && lists.rrf && x.compared), !lists.bm25.length && tab !== 'dense' && notice(tab === 'bm25' ? x.noWords : x.sameList),
  rows(r, tab).map((row) => hitView(w, row)), gone.length > 0 && el('article.gone', null, el('h2', null, x.dropped), gone.map((s) => link(s, 'source', el('span', { lang: 'en' }, breakable(s.title)), icon('open')))),
  el('article.timing', null, more(w, 'time', x.timing, el('dl', null, time(Object.keys(x.step), answer.state === 'failed' ? { ...x.step, ...x.failedStep } : x.step)), r.method === 'dense' && [el('h2', null, x.extra), el('dl', null, time(Object.keys(x.extraStep), x.extraStep))])), el('p.note', null, x.until(date(r.expires)))].flat().filter(Boolean));
}

// ---- Экраны и настройки ----
const PARENT = { history: 'home', record: 'history', settings: 'history' }; const scrolls = {};
const native = inside && app.isVersionAtLeast?.('6.1') ? app.BackButton : null; // кнопка Telegram, на Android она ловит и жест «Назад»
const goBack = () => ($('dialog').open ? $('dialogCancel').click() : go((state.screen === 'explain' ? state.why.from : PARENT[state.screen]) ?? 'home'));
function go(screen) {
  const from = state.screen;
  // Из ленты история открывается заново: её могли изменить с другого устройства
  scrolls[state.screen] = scrollY; if (state.screen === 'home') state.list = null; state.problem = null; state.screen = screen; for (const id of ['home', 'history', 'record', 'settings', 'explain']) $(id).hidden = id !== screen;
  if (screen === 'explain' || (screen === 'record' && from !== 'explain')) scrolls[screen] = 0; draw(); // из разбора возвращаемся на то же место
  scrollTo(0, scrolls[screen] ?? 0); if (native) native[screen === 'home' ? 'hide' : 'show'](); if (screen === 'history') openList();
}
function draw() {
  const x = t(); const home = state.screen === 'home'; document.documentElement.lang = state.lang; document.title = x.title;
  $('left').replaceChildren(icon(home ? 'history' : 'back'), home ? x.history : x.back); $('left').onclick = home ? () => go('history') : goBack; $('left').hidden = !home && Boolean(native) || !inside;
  document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === state.lang)));
  if (home) drawHome(); else ({ history: drawHistory, record: drawRecord, settings: drawSettings, explain: drawWhy })[state.screen]();
}
/** Настройки держим и на устройстве, чтобы не ждать облако при запуске. Главное значение в облаке. */
const prefsKey = `prefs_${user?.id}`; const recalled = () => { try { return JSON.parse(memory.getItem(prefsKey)) ?? {}; } catch { return {}; } };
const recall = (more) => { try { memory.setItem(prefsKey, JSON.stringify({ ...recalled(), ...more })); } catch { /* останется значение из облака */ } };
let chosenLang = false; // язык уже переключили в этом запуске, облако его не меняет
function adopt({ lang, history }) { if (!chosenLang && Object.hasOwn(TEXT, lang ?? '')) state.lang = lang; if (history && !state.unsynced) state.keep = history !== 'off'; }
let known = false; let reading = null;
/** Настройки из облака. Не прочитались: ошибка, следующий вызов попробует снова. */
const ready = () => (known ? Promise.resolve() : (reading ??= loadSettings().finally(() => { reading = null; })));
async function loadSettings() {
  if (state.unsynced) await pushKeep(); // выбор с прошлого запуска важнее старого значения в облаке
  adopt(await cloud.settings()); known = true; recall({ lang: state.lang, history: state.keep ? 'on' : 'off' }); state.cards.forEach((c) => drawCard(c)); draw();
}
function setLang(lang) { if (lang === state.lang) return; chosenLang = true; state.lang = lang; recall({ lang }); state.cards.forEach((c) => drawCard(c)); draw(); if (inside) cloud.set('lang', lang).catch(() => {}); }
const theme = () => { document.documentElement.dataset.theme = app?.colorScheme === 'dark' ? 'dark' : 'light'; };

document.querySelectorAll('[data-lang]').forEach((b) => { b.onclick = () => setLang(b.dataset.lang); });
$('text').addEventListener('input', syncField);
// Поле отпустили: убираем запас высоты. Ждём, чтобы кнопка под пальцем не сдвинулась до нажатия
$('text').addEventListener('blur', () => setTimeout(() => { if (!typing()) state.cards.forEach(({ node }) => { if (node?.style.minHeight) shrink(node, tall(node)); }); }, 300));
// На компьютере Enter отправляет, Shift+Enter переносит строку. На телефоне Enter всегда перенос
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover: hover) and (pointer: fine)').matches) { e.preventDefault(); $('composer').requestSubmit(); } });
$('composer').addEventListener('submit', (e) => {
  e.preventDefault(); syncField(); if ($('send').disabled) return;
  const card = { key: crypto.randomUUID(), question: $('text').value.trim(), saved: null }; $('text').value = ''; state.cards.forEach(({ node }) => { if (node) node.style.minHeight = ''; }); submit(card); card.node.scrollIntoView({ block: 'start', behavior: calm.matches ? 'auto' : 'smooth' });
});
for (const name of ['online', 'offline']) addEventListener(name, () => { state.offline = name === 'offline'; drawHome(); });

theme(); if (inside) { adopt(recalled()); state.unsynced = Boolean(recalled().unsynced); } draw();
if (inside) {
  app.ready(); app.expand?.(); app.onEvent?.('themeChanged', theme); native?.onClick(goBack);
  const linked = new URLSearchParams(location.search).get('q'); if (linked !== null) openWhy({ id: linked }); // кнопка под ответом в чате
  // Настройки читаем до восстановления: при выключенной истории ответ сохранять нельзя
  const settings = ready().catch(() => {});
  checkAccess(); document.addEventListener('visibilitychange', () => { if (!document.hidden && state.closed) checkAccess(); });
  Promise.race([settings, new Promise((r) => setTimeout(r, 5000))]).then(restore);
}
