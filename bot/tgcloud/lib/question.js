// Путь вопроса в два шага. receive работает в обработчике сообщения, у него около 3 с: ищет и сразу отправляет разделы.
// finish работает в фоновой задаче, у неё около 30 с: получает ответ модели и заменяет им первое сообщение.
// watch проверяет, что ответ доставлен: фоновую задачу платформа не повторяет.
import { api, kv, tasks } from 'sdk';
import { now, withDeadline } from './clock.js';
import { embedQuestion, generate } from './cloudflare.js';
import { buildContext } from './context.js';
import { DAY, brief, decision, deliver, retry } from './delivery.js';
import { languageOf } from './llm_request.js';
import * as view from './render.js';
import { parseReply } from './reply.js';
import { activeVersion, chunksFor, dense, lexical } from './search.js';

const EMBED_MS = 1500;    // срок проверен на итерации 0
const QUEUE_BY_MS = 1900; // к этому времени от начала обработки пора отправлять разделы
const MODEL_MS = 20000;   // самый долгий вызов gemma на итерации 4 занял 9,1 с
const RECORD_MS = 25000;  // дольше записать ответ не пытаемся: запуск оборвут около 30-й секунды, а его ещё нужно доставить
const HANDLER_MS = 4000;  // обработчик к этому времени уже завершён или оборван
// Секунд от вопроса до проверок сторожем. К первой задача answer уже завершена или оборвана. Обе ставим сразу:
// задачу платформа не повторяет, и потеря одной не должна отменять другую. Больше нельзя: с повторами вышло бы свыше 10 постановок
const WATCH = [45, 300];

/** Журнал времени без текстов. Его сбой не должен портить ответ. */
const note = (key, value) => kv.set(key, value, { ttl: 14 * 86400 }).catch(() => {});

export const send = (chatId, { html }) => api.sendMessage({ chat_id: chatId, text: html, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });

/** Платформа иногда отклоняет постановку, на итерации 0 так было 25 раз из 270. */
const enqueue = (...task) => retry(() => tasks.enqueue(...task));
/** Ответ обещаем, только если поставлены все задачи: без сторожа обещание могло бы остаться навсегда.
 *  done.answer: ответ уже готовится, даже если обещать его нельзя. */
async function queue(id, saved, done) {
  await kv.set(`q:${id}`, saved, DAY);
  const jobs = [enqueue('answer', { id }).then(() => { done.answer = true; }), ...WATCH.map((delay) => enqueue('watch', { id, after: delay }, { delay }))];
  const failed = (await Promise.allSettled(jobs)).find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
  return true;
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
  const done = {}; const q = await withDeadline(queue(id, { chatId, question, lang, semantic, ver: version.ver, list, sources, at: start }, done), left);
  const queued = Boolean(q.value); if (!queued) log.queueError = q.timeout ? 'тайм-аут' : brief(q.error);
  const before = await now(); log.queue = before - start - log.embed - log.search;
  let shown = false;
  try {
    const m = await send(chatId, view.found(lang, sources, { semantic, queued })); shown = true;
    await retry(() => kv.set(`msg:${id}`, m.message_id, DAY)); // без номера обещание нечем заменить
  } catch (error) { if (!shown && !done.answer) throw error; log.sendError = brief(error); }
  const end = await now(); await note(`log:${id}:first`, { ...log, send: end - before, total: end - start });
}

/** Чем закончился вопрос: текст для чата и сведения о нём. */
function outcome({ lang, sources, semantic }, g) {
  if (g.value) return { text: view.answer(lang, g.value, sources), status: g.value.status, cited: g.value.cited };
  return { text: view[g.error?.limited ? 'limited' : 'failed'](lang, sources, { semantic }), error: g.timeout ? 'тайм-аут' : brief(g.error) };
}

export async function finish(id) {
  const start = await now(); const q = await kv.get(`q:${id}`, { consistent: true }); if (!q) return;
  if (await decision(id).catch(() => null)) return; // задача опоздала, сторож уже ответил: модель не вызываем
  const { chatId, question, sources } = q; const log = { wait: start - q.at };
  const work = async () => {
    const r = await generate(question, buildContext(q.list, await chunksFor(q.ver, q.list)));
    Object.assign(log, { neurons: r.neurons, output: r.output, finish: r.finish });
    const reply = parseReply(r.text, sources.length);
    if (r.finish !== 'stop' || !reply.text) throw new Error('ответ пустой или оборван');
    return reply;
  };
  const g = await withDeadline(work(), MODEL_MS); log.model = (await now()) - start;
  const { text, ...about } = outcome(q, g); Object.assign(log, about, g.value && { dropped: g.value.dropped });
  const before = await now(); Object.assign(log, await deliver(id, chatId, { text, ...about }, { recordBy: start + RECORD_MS, until: q.at + HANDLER_MS }));
  const end = await now(); await note(`log:${id}:answer`, { ...log, deliver: end - before, total: end - q.at });
}

/** Досылает записанный ответ, а если его нет, заменяет обещание разделами. after: через сколько секунд поставлена проверка. */
export async function watch(id, after) {
  const start = await now();
  const q = await retry(() => kv.get(`q:${id}`, { consistent: true })); const found = await decision(id); if (!q || found?.delivered) return;
  const lost = outcome(q, { error: new Error('фоновая задача оборвалась') });
  const log = await deliver(id, q.chatId, lost, { recordBy: start + RECORD_MS, until: start + 1000 });
  await note(`log:${id}:watch`, { after, ready: Boolean(found), ...log, total: (await now()) - q.at });
}
