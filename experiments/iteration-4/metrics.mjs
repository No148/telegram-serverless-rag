// Правила оценки ответов и выбора модели. Чистые функции без файлов и сети. После первого прогона не меняются.
import { languageOf } from '../../bot/tgcloud/lib/llm_request.js';
import { parseReply } from '../../bot/tgcloud/lib/reply.js';

export const RUNS = 2;            // прогонов на модель
export const LEAD = 2;            // на сколько вопросов больше должна решить gemma
export const P95_MS = 6000;       // вызов модели: 10 с минус эмбеддинг 1,5, поиск 0,1, запуск задачи 1 и отправка 1,4
export const UNSUPPORTED_MAX = 5; // из 52 попыток, примерно каждая десятая
export const WORDS = 100;

/** Доля p по ближайшему рангу. */
export const quantile = (values, p) => [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * p) - 1)];
const hasLanguage = (text, lang) => (languageOf(text) === 'ru') === (lang === 'ru');
/** Нужна ли оценка: да, если модель вернула хоть какой-то текст. */
export const needsGrade = (row) => !row.error && parseReply(row.text, row.sources.length).text !== '';

export function checkGrade(question, grade) {
  const fail = (why) => { throw new Error(`${question.id}, оценка ${grade?.key}: ${why}`); };
  if (!grade) throw new Error(`${question.id}: нет оценки`);
  if (typeof grade.unsupported !== 'boolean' || typeof grade.refused !== 'boolean') fail('нужны unsupported и refused');
  if (!Array.isArray(grade.facts) || grade.facts.length !== question.facts.length || !grade.facts.every((x) => typeof x === 'boolean')) fail(`нужно фактов: ${question.facts.length}`);
  return grade;
}

/** Исход одной попытки.
 *  row: { error?, text, finish, ms, neurons, sources: [{ n, section, covers }] }, grade: { facts, unsupported, refused }.
 *  solved: решено или верный отказ. unsupported: есть утверждение без опоры. failed: ошибка, обрыв или пусто. incomplete: остальное. */
export function judge(question, row, grade) {
  const answerable = question.action === 'answer';
  if (!needsGrade(row)) return { outcome: 'failed', answerable, format: [] };
  checkGrade(question, grade);
  const r = parseReply(row.text, row.sources.length); const format = [];
  const language = hasLanguage(r.text, question.lang); const cut = row.finish !== 'stop';
  const sourced = question.facts.map((_, i) => r.cited.some((n) => row.sources[n - 1].covers.includes(i)));
  if (!r.status) format.push('нет статуса');
  if (r.dropped.length) format.push('чужой номер источника');
  if (r.urls) format.push('ссылка в тексте');
  if (!language) format.push('другой язык');
  if (cut) format.push('обрыв');
  if (r.text.split(/\s+/).length > WORDS) format.push(`больше ${WORDS} слов`);
  if (!answerable && r.status === 'answer' && grade.refused) format.push('отказ со статусом answer');
  const good = answerable ? r.status !== 'none' && !grade.refused && grade.facts.every(Boolean) && sourced.every(Boolean) : grade.refused;
  const outcome = grade.unsupported ? 'unsupported' : cut ? 'failed' : good && language ? 'solved' : 'incomplete';
  return { outcome, answerable, format, sourced, refused: grade.refused };
}

/** attempts: [{ question, row, grade, full }] одной модели, full: все факты были в переданном тексте. */
export function summarize(attempts) {
  const judged = attempts.map((a) => ({ ...a, ...judge(a.question, a.row, a.grade) })); const byId = new Map();
  for (const a of judged) byId.set(a.question.id, [...(byId.get(a.question.id) ?? []), a]);
  for (const [id, list] of byId) if (list.length !== RUNS) throw new Error(`${id}: попыток ${list.length}, нужно ${RUNS}`);
  const both = (answerable) => [...byId].filter(([, l]) => l[0].answerable === answerable && l.every((a) => a.outcome === 'solved')).map(([id]) => id);
  const count = (f) => judged.filter(f).length; const format = {};
  for (const a of judged) for (const f of a.format) format[f] = (format[f] ?? 0) + 1;
  const neurons = judged.filter((a) => a.row.neurons !== undefined).map((a) => a.row.neurons);
  return {
    attempts: judged.length, solved: both(true), refusals: both(false),
    outcomes: Object.fromEntries(['solved', 'incomplete', 'unsupported', 'failed'].map((o) => [o, count((a) => a.outcome === o)])),
    falseRefusals: count((a) => a.answerable && a.full && a.refused), format,
    p50: quantile(judged.map((a) => a.row.ms), 0.5), p95: quantile(judged.map((a) => a.row.ms), 0.95),
    total: { p50: quantile(judged.map((a) => a.row.totalMs), 0.5), p95: quantile(judged.map((a) => a.row.totalMs), 0.95), max: Math.max(...judged.map((a) => a.row.totalMs)) }, repeated: count((a) => a.row.tries > 1),
    neurons: neurons.length ? { mean: neurons.reduce((x, y) => x + y, 0) / neurons.length, max: Math.max(...neurons) } : null,
    byId: Object.fromEntries([...byId].map(([id, l]) => [id, l.map((a) => a.outcome)])),
  };
}

/** gpt-oss остаётся, если gemma не выполнила все четыре условия. Затем выбранную модель сверяем с порогами остановки. */
export function choose({ gptoss, gemma }) {
  const conditions = {
    [`решила хотя бы на ${LEAD} вопроса больше`]: gemma.solved.length >= gptoss.solved.length + LEAD,
    'верных отказов не меньше': gemma.refusals.length >= gptoss.refusals.length,
    'ответов без опоры не больше': gemma.outcomes.unsupported <= gptoss.outcomes.unsupported,
    'p95 вызова до 6 с': gemma.p95 <= P95_MS,
  };
  const model = Object.values(conditions).every(Boolean) ? 'gemma' : 'gptoss'; const s = { gptoss, gemma }[model];
  const stop = [s.p95 > P95_MS && 'p95 вызова больше 6 с', s.outcomes.unsupported > UNSUPPORTED_MAX && `ответов без опоры больше ${UNSUPPORTED_MAX}`].filter(Boolean);
  return { model, conditions, stop };
}
