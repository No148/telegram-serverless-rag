// Путь вопроса в два шага. receive работает в обработчике сообщения, у него около 3 с: ищет и сразу отправляет разделы.
// finish работает в фоновой задаче, у неё около 30 с: получает ответ модели и заменяет им первое сообщение.
import { api, kv, tasks } from 'sdk';
import { now, withDeadline } from './clock.js';
import { embedQuestion, generate } from './cloudflare.js';
import { buildContext } from './context.js';
import { languageOf } from './llm_request.js';
import * as view from './render.js';
import { parseReply } from './reply.js';
import { activeVersion, chunksFor, dense, lexical } from './search.js';

const EMBED_MS = 1500;    // срок проверен на итерации 0
const QUEUE_BY_MS = 1900; // к этому времени от начала обработки пора отправлять разделы
const MODEL_MS = 20000;   // самый долгий вызов gemma на итерации 4 занял 9,1 с
const HANDLER_MS = 4000;  // обработчик к этому времени уже завершён или оборван
const DAY = { ttl: 86400 };
const brief = (e) => String(e?.message ?? e).slice(0, 160);

/** Журнал времени без текстов. Его сбой не должен портить ответ. */
const note = (key, value) => kv.set(key, value, { ttl: 14 * 86400 }).catch(() => {});

export const send = (chatId, { html }) => api.sendMessage({ chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });

/** Платформа иногда отклоняет постановку, на итерации 0 так было 25 раз из 270. */
async function queue(id, saved) {
  await kv.set(`q:${id}`, saved, DAY);
  for (let left = 3; ; left--) try { await tasks.enqueue('answer', { id }); return true; } catch (e) { if (left === 1) throw e; }
}

/** id: номер обновления Telegram, он не повторяется. */
export async function receive({ id, chatId, question }) {
  const start = await now(); const lang = languageOf(question); const log = { at: start };
  const version = await activeVersion(); if (!version) throw new Error('корпус не загружен');
  const e = await withDeadline(embedQuestion(question), EMBED_MS); const semantic = Boolean(e.value);
  log.embed = (await now()) - start; if (!semantic) log.embedError = e.timeout ? 'тайм-аут' : brief(e.error);
  const list = semantic ? await dense(version, e.value) : await lexical(version, question);
  if (!list.length) { await send(chatId, view.say(lang, 'nothing')); return; }
  const sources = buildContext(list, await chunksFor(version.ver, list)).map(({ n, title, url }) => ({ n, title, url }));
  log.search = (await now()) - start - log.embed;

  // Задачу ставим до отправки: если обработчик оборвут, ответ всё равно придёт, уже отдельным сообщением
  const left = Math.max(200, start + QUEUE_BY_MS - (await now()));
  const q = await withDeadline(queue(id, { chatId, question, lang, semantic, ver: version.ver, list, sources, at: start }), left);
  const queued = Boolean(q.value); if (!queued) log.queueError = q.timeout ? 'тайм-аут' : brief(q.error);
  const before = await now(); log.queue = before - start - log.embed - log.search;
  try {
    const m = await send(chatId, view.found(lang, sources, { semantic, queued }));
    await kv.set(`msg:${id}`, m.message_id, DAY);
  } catch (error) { if (!queued) throw error; log.sendError = brief(error); }
  const end = await now(); await note(`log:${id}:first`, { ...log, send: end - before, total: end - start });
}

/** Ждёт номер первого сообщения: модель может ответить раньше, чем обработчик его запишет. */
async function messageOf(id, until) {
  for (;;) {
    let m = null; try { m = await kv.get(`msg:${id}`, { consistent: true }); } catch { /* попробуем ещё раз */ }
    if (m || (await now()) >= until) return m;
    await withDeadline(new Promise(() => {}), 200);
  }
}
/** Заменяет первое сообщение. Если не вышло, пробует без разметки, затем новым сообщением. */
async function deliver(chatId, messageId, { html, plain }) {
  const quiet = { chat_id: chatId, link_preview_options: { is_disabled: true } }; const edit = { ...quiet, message_id: messageId };
  const ways = [
    ...(messageId ? [['edit', () => api.editMessageText({ ...edit, text: html, parse_mode: 'HTML' })], ['editPlain', () => api.editMessageText({ ...edit, text: plain })]] : []),
    ['send', () => api.sendMessage({ ...quiet, text: html, parse_mode: 'HTML' })], ['sendPlain', () => api.sendMessage({ ...quiet, text: plain })],
  ];
  const errors = [];
  for (const [way, go] of ways) try { await go(); return { way, ...(errors.length && { errors }) }; } catch (e) { errors.push(`${way}: ${brief(e)}`); }
  return { way: null, errors };
}

export async function finish(id) {
  const start = await now(); const q = await kv.get(`q:${id}`, { consistent: true }); if (!q) return;
  const { chatId, question, lang, sources } = q; const log = { wait: start - q.at };
  const work = async () => {
    const r = await generate(question, buildContext(q.list, await chunksFor(q.ver, q.list)));
    Object.assign(log, { neurons: r.neurons, output: r.output, finish: r.finish });
    const reply = parseReply(r.text, sources.length);
    if (r.finish !== 'stop' || !reply.text) throw new Error('ответ пустой или оборван');
    return reply;
  };
  const g = await withDeadline(work(), MODEL_MS); log.model = (await now()) - start;
  if (g.value) Object.assign(log, { status: g.value.status, cited: g.value.cited, dropped: g.value.dropped }); else log.error = g.timeout ? 'тайм-аут' : brief(g.error);
  const text = g.value ? view.answer(lang, g.value, sources) : view.failed(lang, sources, q);
  const before = await now(); Object.assign(log, await deliver(chatId, await messageOf(id, q.at + HANDLER_MS), text));
  const end = await now(); await note(`log:${id}:answer`, { ...log, deliver: end - before, total: end - q.at });
}
