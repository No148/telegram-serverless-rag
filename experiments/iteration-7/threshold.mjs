// Сравнение порогов 3600 и 6000 на отладочных вопросах. Правила в README.md, записаны до прогона.
//   node threshold.mjs plan      какие вопросы затронуты, модели не вызывает
//   node threshold.mjs run       ВЫЗЫВАЕТ МОДЕЛЬ, 32 вызова, пишет local/answers.jsonl, продолжает с того же места
//   node threshold.mjs grade     local/grade.jsonl: ответы без порога и номера прогона
//   node threshold.mjs report    таблицы и решение из local/answers.jsonl (или --answers) и results/grades.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as next from '../../bot/tgcloud/lib/context.js';
import { LLMS, MAX_TOKENS, SYSTEM, TEMPERATURE, llmRequest } from '../../bot/tgcloud/lib/llm_request.js';
import { parseReply } from '../../bot/tgcloud/lib/reply.js';
import { args, isMain, loadChunks, loadQuestions, sha } from '../iteration-2/data.mjs';
import { loadRrf } from '../iteration-3/stand_check.mjs';
import { bySection, covers } from '../iteration-4/context.mjs';
import * as old from '../iteration-4/frozen/context.mjs';
import { RUNS, needsGrade, summarize } from '../iteration-4/metrics.mjs';
import { attempt } from '../iteration-4/run.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)); const DEV = path.join(HERE, '../iteration-1/data/dev.jsonl');
export const MODEL = 'gemma'; export const STOP_NEURONS = 1500; export const PARALLEL = 4;
const BUILD = { 3600: old, 6000: next }; export const LIMITS = Object.keys(BUILD).map(Number);
for (const n of LIMITS) if (BUILD[n].WHOLE_LIMIT !== n) throw new Error(`порог ${n}: в коде ${BUILD[n].WHOLE_LIMIT}`);
const jsonl = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const write = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, rows.map((r) => JSON.stringify(r) + '\n').join('')); };

/** Оба контекста каждого вопроса. full: все факты есть в тексте, который получит модель. */
export function prepareAll(questions, tops, chunksOf) {
  return questions.map((question, i) => {
    const by = Object.fromEntries(LIMITS.map((limit) => {
      const sources = BUILD[limit].buildContext(tops[i], chunksOf).map((s) => ({ ...s, covers: covers(question, s, chunksOf) })); const known = new Set(sources.flatMap((s) => s.covers));
      return [limit, { question, sources, full: question.action === 'answer' && question.facts.every((_, k) => known.has(k)) }];
    }));
    return { question, by, changed: by[3600].sources.some((s, k) => s.text !== by[6000].sources[k].text) };
  });
}
export const load = () => { const set = loadQuestions(DEV); return prepareAll(set.questions, loadRrf(set).map((r) => r.list.map((x) => [x.section, x.score, x.chunk])), bySection(loadChunks())); };
export const keyOf = (id, limit, run) => sha(JSON.stringify(['threshold', id, limit, run])).slice(0, 12);
export const planOf = (list) => list.filter((x) => x.changed).flatMap((x) => LIMITS.flatMap((limit) => Array.from({ length: RUNS }, (_, i) => ({ key: keyOf(x.question.id, limit, i + 1), item: x.by[limit], model: MODEL, limit, run: i + 1 })))).sort((a, b) => (a.key < b.key ? -1 : 1));

/** До PARALLEL вызовов одновременно. Каждый ответ сразу пишем в файл. Ошибка останавливает новые вызовы, начатые завершаются. */
export async function runAll({ plan, head, send, file, pause, log = () => {} }) {
  if (!fs.existsSync(file)) write(file, [head]);
  const [was, ...rows] = jsonl(file); if (JSON.stringify(was) !== JSON.stringify(head)) throw new Error('файл начат с другим кодом или данными');
  const done = new Set(rows.map((r) => r.key)); const todo = plan.filter((p) => !done.has(p.key)); let used = rows.reduce((s, r) => s + (r.neurons ?? 0), 0); let stop = null;
  const worker = async () => {
    for (;;) {
      if (stop || !todo.length) return; if (used >= STOP_NEURONS) { stop = new Error(`израсходовано ${Math.round(used)} нейронов, остановка`); return; }
      const p = todo.shift();
      try {
        const r = await attempt(send, p, pause); used += r.neurons ?? 0;
        const row = { key: p.key, id: p.item.question.id, limit: p.limit, run: p.run, at: new Date().toISOString(), sources: p.item.sources.map(({ n, section, whole, chunks, covers: c }) => ({ n, section, whole, chunks, covers: c })), ...r };
        fs.appendFileSync(file, JSON.stringify(row) + '\n'); rows.push(row); log(row);
      } catch (e) { stop ??= e; }
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker)); if (stop) throw stop;
  return { attempts: rows.length, neurons: Math.round(used * 10) / 10 };
}
/** Ответ в том виде, в котором его показал бы нынешний бот. */
export function shown(row) { if (row.error) return row; const r = parseReply(row.text, row.sources.length); return { ...row, text: `${r.status ? `STATUS: ${r.status}\n` : ''}${r.text}` }; }
export function blind(list, rows) {
  const byId = new Map(list.map((x) => [x.question.id, x]));
  return rows.map(shown).filter(needsGrade).sort((a, b) => (a.key < b.key ? -1 : 1)).map((r) => { const { question: q } = byId.get(r.id); return { key: r.key, id: r.id, question: q.question, ...(q.action === 'answer' ? { facts: q.facts.map((f) => f.fact) } : { boundary: q.boundary }), answer: r.text }; });
}
export function decide(a, b) { const solved = (s) => s.solved.length + s.refusals.length; return solved(b) >= solved(a) && b.outcomes.unsupported <= a.outcomes.unsupported ? 6000 : null; }
export function compare(list, rows, grades) {
  const plan = planOf(list); const byKey = new Map(rows.map(shown).map((r) => [r.key, r])); const marks = new Map(grades.map((g) => [g.key, g]));
  if (rows.length !== plan.length || byKey.size !== plan.length || plan.some((p) => !byKey.has(p.key))) throw new Error(`ответов ${rows.length}, нужно ${plan.length} по плану`);
  const need = [...byKey.values()].filter(needsGrade).map((r) => r.key); if (marks.size !== grades.length || need.length !== grades.length || need.some((k) => !marks.has(k))) throw new Error('оценки не соответствуют ответам');
  const sums = Object.fromEntries(LIMITS.map((limit) => [limit, summarize(plan.filter((p) => p.limit === limit).map((p) => ({ question: p.item.question, full: p.item.full, row: byKey.get(p.key), grade: marks.get(p.key) })))]));
  return { sums, keep: decide(sums[3600], sums[6000]) };
}
export function report(list, rows, grades) {
  const { sums, keep } = compare(list, rows, grades); const table = (head, body) => [head, head.map(() => '---'), ...body].map((r) => `| ${r.join(' | ')} |`).join('\n'); const num = (x) => x.toFixed(1).replace('.', ',');
  const both = LIMITS.map((n) => sums[n]); const line = (title, f) => [title, ...both.map(f)];
  return [table(['Показатель', ...LIMITS], [
    line('Решено в обоих прогонах, из 7 с ответом', (s) => s.solved.length), line('Верный отказ в обоих прогонах, из 1', (s) => s.refusals.length),
    ...[['решено', 'solved'], ['неполно', 'incomplete'], ['без опоры', 'unsupported'], ['сбой', 'failed']].map(([t, k]) => line(`Попыток из 16: ${t}`, (s) => s.outcomes[k])),
    line('Нейронов на ответ, среднее / наибольшее', (s) => `${num(s.neurons.mean)} / ${num(s.neurons.max)}`), line('Вызов модели, мс, p50 / наибольшее', (s) => `${s.p50} / ${s.total.max}`),
  ]), table(['Вопрос', ...LIMITS.flatMap((n) => [`Факты в контексте, ${n}`, `Попытки, ${n}`])], list.filter((x) => x.changed).map((x) => [x.question.id, ...LIMITS.flatMap((n) => [x.question.action !== 'answer' ? '–' : x.by[n].full ? 'все' : 'не все', sums[n].byId[x.question.id].join(', ')])])),
  keep ? '**По правилу порог 6000 остаётся.**' : '**Правило не выполнено, разбираем причину.**'].join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const a = args(); const [command] = a._; const list = load(); const plan = planOf(list); const file = a.answers ?? path.join(HERE, 'local/answers.jsonl');
  const code = sha(['threshold.mjs', '../iteration-4/frozen/context.mjs', '../../bot/tgcloud/lib/context.js', '../../bot/tgcloud/lib/llm_request.js'].map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replaceAll('\r\n', '\n')).join('\0'));
  const head = { kind: 'answers', questions: 'dev', mode: 'rrf', limits: LIMITS, code, system: sha(SYSTEM), params: { model: LLMS[MODEL].id, runs: RUNS, maxTokens: MAX_TOKENS, temperature: TEMPERATURE } };
  if (command === 'plan') console.log({ calls: plan.length, changed: list.filter((x) => x.changed).map((x) => `${x.question.id} ${LIMITS.map((n) => x.by[n].full).join('→')}`) });
  else if (command === 'run') {
    const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = await import('../../bot/tgcloud/lib/secrets.js');
    const send = async (model, messages) => {
      const { url, options } = llmRequest(model, messages, { account, token });
      try { const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) }); return { status: r.status, text: await r.text() }; } catch (e) { throw e.name === 'TimeoutError' ? Object.assign(new Error('нет ответа 30 с'), { timeout: true }) : e; }
    };
    let n = 0; console.log(await runAll({ plan, head, send, file, log: (r) => { if (++n % 8 === 0 || r.error) console.log(n, r.ms, r.error ?? ''); } }));
  } else if (command === 'grade') {
    const rows = blind(list, jsonl(file).slice(1)); write(path.join(HERE, 'local/grade.jsonl'), rows); write(path.join(HERE, 'local/sources.jsonl'), list.filter((x) => x.changed).map((x) => ({ id: x.question.id, sources: x.by[6000].sources.map(({ n, section, text }) => ({ n, section, text })) }))); console.log(`на оценку ${rows.length}`);
  } else if (command === 'report') process.stdout.write(report(list, jsonl(file).slice(1), jsonl(a.grades ?? path.join(HERE, 'results/grades.jsonl'))));
  else throw new Error('команда: plan, run, grade или report');
}
