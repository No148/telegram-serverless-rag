// Ответы бота на контрольные вопросы: выбранный режим поиска, контекст, модель и разбор те же, что в боте.
//   HOLDOUT=open node answers.mjs run    --dev <файл> --mode bge|rrf   ВЫЗЫВАЕТ МОДЕЛЬ, пишет local/answers.jsonl, продолжает с того же места
//   HOLDOUT=open node answers.mjs grade  --dev <файл> --mode bge|rrf   пишет local/grade.jsonl: ответы, факты и тексты источников для оценки
//   HOLDOUT=open node answers.mjs report --dev <файл> --mode bge|rrf   таблицы из local/answers.jsonl и results/<набор>/grades.jsonl
import fs from 'node:fs';
import path from 'node:path';
import { LLMS, MAX_TOKENS, SYSTEM, TEMPERATURE, llmRequest } from '../../bot/tgcloud/lib/llm_request.js';
import { parseReply } from '../../bot/tgcloud/lib/reply.js';
import { args, isMain, loadChunks, loadQuestions, sha } from '../iteration-2/data.mjs';
import { bySection, codeSha, prepare } from '../iteration-4/context.mjs';
import { RUNS, needsGrade, summarize } from '../iteration-4/metrics.mjs';
import { attempt, keyOf } from '../iteration-4/run.mjs';
import { HERE, TYPES, loadTypes } from './control.mjs';
import { loadRuns, table } from './report.mjs';

export const MODEL = 'gemma'; export const STOP_NEURONS = 5000; // остаток дневного лимита нужен живому боту
const LIB = '../../bot/tgcloud/lib/'; const jsonl = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
/** Первые пять разделов режима в том виде, в котором их ждёт buildContext. */
export const topOf = (run, mode, i) => (mode === 'rrf' ? run.rows[i].list.map((x) => [x.section, x.score, x.chunk]) : run.rows[i].top);
export function items(set, runs, mode, chunksOf) { return set.questions.map((q, i) => prepare(q, topOf(runs[mode], mode, i), chunksOf)); }
/** Оценку итерации 4 считает прежний разбор. Подаём ему то, что показал бы бот: статус и текст после нынешнего разбора. */
export function shown(row) {
  if (row.error) return row; const r = parseReply(row.text, row.sources.length);
  return { ...row, text: `${r.status ? `STATUS: ${r.status}\n` : ''}${r.text}` };
}
export const planOf = (list) => list.flatMap((item) => Array.from({ length: RUNS }, (_, i) => ({ key: keyOf(item.question.id, MODEL, i + 1), item, model: MODEL, run: i + 1 }))).sort((a, b) => (a.key < b.key ? -1 : 1));

export async function runAll({ list, head, send, file, pause, log = () => {} }) {
  fs.mkdirSync(path.dirname(file), { recursive: true }); if (!fs.existsSync(file)) fs.writeFileSync(file, JSON.stringify(head) + '\n');
  const [old, ...rows] = jsonl(file); if (JSON.stringify(old) !== JSON.stringify(head)) throw new Error('файл начат с другим кодом, режимом или данными');
  const done = new Set(rows.map((r) => r.key)); let used = rows.reduce((s, r) => s + (r.neurons ?? 0), 0);
  for (const p of planOf(list)) {
    if (done.has(p.key)) continue; if (used >= STOP_NEURONS) throw new Error(`израсходовано ${Math.round(used)} нейронов, остановка`);
    const r = await attempt(send, p, pause); used += r.neurons ?? 0;
    fs.appendFileSync(file, JSON.stringify({ key: p.key, id: p.item.question.id, model: MODEL, run: p.run, at: new Date().toISOString(), sources: p.item.sources.map(({ n, section, covers }) => ({ n, section, covers })), ...r }) + '\n');
    done.add(p.key); log({ done: done.size, ms: r.ms, tries: r.tries, neurons: r.neurons, error: r.error });
  }
  return { attempts: done.size, neurons: Math.round(used) };
}
/** Попытки с оценками. Лишняя, повторная или пропущенная оценка останавливает отчёт. */
export function join(list, rows, grades) {
  const byKey = new Map(grades.map((g) => [g.key, g])); const seen = rows.map(shown); const need = new Set(seen.filter(needsGrade).map((r) => r.key));
  if (byKey.size !== grades.length || grades.some((g) => !need.has(g.key))) throw new Error('лишняя или повторная оценка');
  const missing = [...need].filter((k) => !byKey.has(k)); if (missing.length) throw new Error(`нет оценок: ${missing.length}`);
  const byId = new Map(list.map((x) => [x.question.id, x])); return seen.map((row) => ({ question: byId.get(row.id).question, full: byId.get(row.id).full, row, grade: byKey.get(row.key) }));
}
export function report(list, rows, grades, types) {
  const s = summarize(join(list, rows, grades)); const ask = list.filter((x) => x.question.action === 'answer'); const no = list.length - ask.length; const full = ask.filter((x) => x.full).map((x) => x.question.id);
  const both = (ids) => ids.filter((id) => s.byId[id].every((o) => o === 'solved')).length; const one = (x) => x.toFixed(1).replace('.', ','); const rest = ask.map((x) => x.question.id).filter((id) => !full.includes(id));
  const attempts = (ids, o) => ids.flatMap((id) => s.byId[id]).filter((x) => x === o).length;
  const line = (title, ids) => [title, ids.length, both(ids), ...['solved', 'incomplete', 'unsupported', 'failed'].map((o) => attempts(ids, o))];
  return [
    '## Ответы', table(['Вопросы', 'Всего', 'Решено в обоих прогонах', 'Попыток: решено', 'неполно', 'без опоры', 'сбой'], [
      line('С ответом', ask.map((x) => x.question.id)), line('из них все факты были в контексте', full), line('из них фактов не хватало', rest), line('Без ответа, верный отказ', list.filter((x) => x.question.action !== 'answer').map((x) => x.question.id)),
      ...TYPES.map((t) => line(`Тип ${t}`, ask.map((x) => x.question.id).filter((id) => types.byId.get(id) === t))),
    ]),
    `Вопросов без ответа ${no}. Ложных отказов при полном контексте: ${s.falseRefusals} попыток. Вызов модели, мс: p50 ${s.p50}, p95 ${s.p95}, наибольшее ${s.total.max}. Нейронов на ответ: среднее ${one(s.neurons.mean)}, наибольшее ${one(s.neurons.max)}. Нарушения формата: ${Object.entries(s.format).map(([k, n]) => `${k} ${n}`).join(', ') || 'нет'}.`,
    '### По вопросам', table(['Вопрос', 'Факты в контексте', 'Попытки'], list.map((x) => [x.question.id, x.question.action === 'answer' ? (x.full ? 'все' : 'не все') : '–', s.byId[x.question.id].join(', ')])),
  ].join('\n\n') + '\n';
}

if (isMain(import.meta.url)) {
  const a = args(); const [command] = a._; const { mode } = a; if (!['bge', 'rrf'].includes(mode)) throw new Error('нужен --mode bge или rrf');
  const set = loadQuestions(a.dev); const dir = a.runs ?? path.join(HERE, 'results', set.name); const runs = loadRuns(set, dir); const list = items(set, runs, mode, bySection(loadChunks()));
  const file = a.answers ?? path.join(HERE, 'local', 'answers.jsonl');
  const head = { kind: 'answers', questions: set.name, labels: set.labelsSha, mode, list: sha(JSON.stringify(runs[mode].rows)), code: codeSha([`${LIB}context.js`, `${LIB}llm_request.js`, `${LIB}reply.js`]), system: sha(SYSTEM), params: { model: LLMS[MODEL].id, runs: RUNS, maxTokens: MAX_TOKENS, temperature: TEMPERATURE } };
  if (command === 'run') {
    const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_API_TOKEN: token } = await import('../iteration-0/tgcloud/lib/secrets.js');
    const send = async (model, messages) => {
      const { url, options } = llmRequest(model, messages, { account, token });
      try { const r = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) }); return { status: r.status, text: await r.text() }; } catch (e) { throw e.name === 'TimeoutError' ? Object.assign(new Error('нет ответа 30 с'), { timeout: true }) : e; }
    };
    console.log(await runAll({ list, head, send, file, log: (r) => { if (r.done % 10 === 0 || r.error) console.log(JSON.stringify(r)); } }));
  } else if (command === 'grade') {
    const byId = new Map(list.map((x) => [x.question.id, x])); const rows = jsonl(file).slice(1).map(shown).filter(needsGrade).map((r) => { const { question: q, sources } = byId.get(r.id); return { key: r.key, id: r.id, question: q.question, ...(q.action === 'answer' ? { facts: q.facts.map((f) => f.fact) } : { reason: q.reason, boundary: q.boundary }), answer: r.text, sources: sources.map(({ n, section, text }) => ({ n, section, text })) }; });
    fs.writeFileSync(path.join(path.dirname(file), 'grade.jsonl'), rows.map((r) => JSON.stringify(r) + '\n').join('')); console.log(`на оценку ${rows.length}`);
  } else if (command === 'report') process.stdout.write(report(list, jsonl(file).slice(1), jsonl(a.grades ?? path.join(dir, 'grades.jsonl')), loadTypes(set, a.types)));
  else throw new Error('команда: run, grade или report');
}
