// Прогон моделей ответа. ВЫЗЫВАЕТ МОДЕЛИ и расходует дневной лимит Cloudflare.
//   node run.mjs --dev ../iteration-1/data/dev.jsonl --refusals data/dev-refusals.jsonl
// Пишет local/answers.jsonl после каждого вызова, повторный запуск продолжает с того же места.
// Порядок вызовов задаёт хеш, поэтому обе модели и оба прогона перемешаны и время сравнимо.
import fs from 'node:fs';
import path from 'node:path';
import { LLMS, MAX_TOKENS, SYSTEM, TEMPERATURE, llmRequest, messagesFor, parseCompletion } from '../../bot/tgcloud/lib/llm_request.js';
import { args, isMain, sha } from '../iteration-2/data.mjs';
import { HERE, codeSha, filesFrom, load } from './context.mjs';
import { RUNS } from './metrics.mjs';

export const DAY_NEURONS = 9000; // из 10 000 бесплатных в сутки UTC. Платный расход не разрешён
export const ANSWERS = path.join(HERE, 'local/answers.jsonl');
const LIB = '../../bot/tgcloud/lib/'; const CODE = [`${LIB}context.js`, `${LIB}llm_request.js`, `${LIB}reply.js`, 'context.mjs', 'metrics.mjs', 'run.mjs'];
const quota = (e) => /neurons|daily free allocation/i.test(e.message);
const transient = (e) => !e.timeout && (e.status === undefined || e.status === 408 || e.status === 429 || e.status >= 500);

/** Ключ попытки не раскрывает модель тому, кто оценивает. */
export const keyOf = (id, model, run) => sha(JSON.stringify([id, model, run])).slice(0, 12);
export const planOf = (items) => items.flatMap((item) => Object.keys(LLMS).flatMap((model) => Array.from({ length: RUNS }, (_, i) => ({ key: keyOf(item.question.id, model, i + 1), item, model, run: i + 1 })))).sort((a, b) => (a.key < b.key ? -1 : 1));
export const headOf = (inputs) => ({ kind: 'answers', ...inputs, code: codeSha(CODE), system: sha(SYSTEM), params: { runs: RUNS, maxTokens: MAX_TOKENS, temperature: TEMPERATURE, models: Object.fromEntries(Object.entries(LLMS).map(([k, m]) => [k, { id: m.id, ...m.extra }])) } });

/** До трёх попыток при временной ошибке. ms: последний вызов, totalMs: все вызовы и паузы между ними.
 *  Исчерпанный лимит останавливает весь прогон. */
export async function attempt(send, { item, model }, pause = 2000) {
  const messages = messagesFor(item.question.question, item.sources);
  const start = performance.now();
  for (let tries = 1; ; tries++) {
    const t = performance.now(); const spent = () => { const end = performance.now(); return { ms: Math.round(end - t), totalMs: Math.round(end - start) }; };
    try { const r = await send(model, messages); const time = spent(); return { tries, ...time, ...parseCompletion(model, r.status, r.text) }; } catch (e) {
      if (quota(e)) throw new Error(`исчерпан дневной лимит, продолжить после 00:00 UTC. ${e.message}`);
      if (!transient(e) || tries === 3) return { tries, ...spent(), error: String(e.message).slice(0, 200) };
      await new Promise((r) => setTimeout(r, pause * tries));
    }
  }
}
export async function runAll({ items, inputs, send, file = ANSWERS, pause, log = () => {} }) {
  const head = headOf(inputs); fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(head) + '\n');
  const [old, ...rows] = fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  if (JSON.stringify(old) !== JSON.stringify(head)) throw new Error('файл начат с другим кодом, инструкцией или данными');
  const done = new Set(rows.map((r) => r.key)); const plan = planOf(items); let n = done.size;
  const day = () => new Date().toISOString().slice(0, 10);
  for (const p of plan) {
    if (done.has(p.key)) continue;
    const used = rows.filter((r) => r.at.startsWith(day())).reduce((s, r) => s + (r.neurons ?? 0), 0);
    if (used >= DAY_NEURONS) throw new Error(`за сутки израсходовано ${Math.round(used)} нейронов, продолжить после 00:00 UTC`);
    const r = await attempt(send, p, pause);
    const row = { key: p.key, id: p.item.question.id, model: p.model, run: p.run, at: new Date().toISOString(), sources: p.item.sources.map(({ n: num, section, covers }) => ({ n: num, section, covers })), ...r };
    fs.appendFileSync(file, JSON.stringify(row) + '\n'); rows.push(row);
    log({ done: ++n, of: plan.length, ms: r.ms, totalMs: r.totalMs, tries: r.tries, neurons: r.neurons, error: r.error });
  }
  return n;
}

if (isMain(import.meta.url)) {
  const { items, inputs } = load(filesFrom(args()));
  if (items.length !== 26) throw new Error(`вопросов ${items.length}, нужно 26: оба файла разметки`);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = await import('../iteration-0/tgcloud/lib/secrets.js');
  const send = async (model, messages) => {
    const { url, options } = llmRequest(model, messages, { account, token });
    try { const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) }); return { status: r.status, text: await r.text() }; }
    catch (e) { throw e.name === 'TimeoutError' ? Object.assign(new Error('нет ответа 30 с'), { timeout: true }) : e; }
  };
  await runAll({ items, inputs, send, log: (r) => console.log(JSON.stringify(r)) });
}
