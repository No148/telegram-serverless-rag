// Контекст для модели по сохранённым спискам dense. Модели не вызывает, нужна локальная сборка корпуса.
//   node context.mjs --dev ../iteration-1/data/dev.jsonl [--refusals data/dev-refusals.jsonl] [--out <папка>]
// Пишет results/dev/context.jsonl без текстов: какие фрагменты получит модель и какие факты в них есть.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SECTIONS, WHOLE_LIMIT, buildContext, size } from '../../bot/tgcloud/lib/context.js';
import { CORPUS, args, isMain, loadChunks, loadQuestions, sha } from '../iteration-2/data.mjs';
import { parseRun } from '../iteration-2/report.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LISTS = { dev: path.join(HERE, '../iteration-2/results/dev/bge.jsonl'), 'dev-refusals': path.join(HERE, 'results/dev-refusals/bge.jsonl') };
/** Переводы строк не влияют: Git на Windows меняет их при выгрузке. */
export const codeSha = (files) => sha(files.map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replaceAll('\r\n', '\n')).join('\0'));

/** Фрагменты каждого раздела по порядку: [номер, текст, места]. Номера с единицы, как на стенде. */
export function bySection(chunks) {
  const out = new Map();
  chunks.forEach((c, i) => { if (!out.has(c.section_id)) out.set(c.section_id, []); out.get(c.section_id).push([i + 1, c.text, c.spans]); });
  return (section) => out.get(section) ?? (() => { throw new Error(`в корпусе нет раздела ${section}`); })();
}
/** Номера фактов, которые подтверждает этот источник: все размеченные места раздела есть в переданных фрагментах. */
export function covers(question, source, chunksOf) {
  const spans = chunksOf(source.section).filter(([num]) => source.chunks.includes(num)).flatMap(([, , s]) => s);
  const has = (p) => spans.some((s) => s.block === p.block && s.row === p.row);
  return question.facts.flatMap((f, i) => (f.evidence.some((e) => e.section_id === source.section && e.places.every(has)) ? [i] : []));
}
export function prepare(question, top, chunksOf) {
  const sources = buildContext(top, chunksOf).map((s) => ({ ...s, covers: covers(question, s, chunksOf) }));
  const known = new Set(sources.flatMap((s) => s.covers));
  return { question, sources, chars: sources.reduce((n, s) => n + size(s.text), 0), full: question.action === 'answer' && question.facts.every((_, i) => known.has(i)) };
}
/** files: пути к разметке. Возвращает подготовленные вопросы и хеши всего, от чего зависит результат. */
export function load(files, lists = LISTS) {
  const chunksOf = bySection(loadChunks()); const inputs = { corpus: CORPUS, sets: {} };
  const items = files.flatMap((file) => {
    const set = loadQuestions(file); const bytes = fs.readFileSync(lists[set.name]); const run = parseRun(bytes.toString('utf8'), set);
    if (run.head.method !== 'bge' || run.head.corpus !== CORPUS) throw new Error(`${set.name}: нужен список bge на корпусе ${CORPUS.slice(0, 8)}`);
    inputs.sets[set.name] = { labels: set.labelsSha, list: sha(bytes) };
    return set.questions.map((q, i) => prepare(q, run.rows[i].top, chunksOf));
  });
  return { items, inputs };
}
export const filesFrom = (a) => [a.dev, a.refusals].filter(Boolean);

if (isMain(import.meta.url)) {
  const a = args(); const { items, inputs } = load(filesFrom(a));
  const head = { kind: 'context', ...inputs, code: codeSha(['../../bot/tgcloud/lib/context.js', 'context.mjs']), params: { sections: SECTIONS, wholeLimit: WHOLE_LIMIT } };
  const rows = items.map((x) => ({ id: x.question.id, chars: x.chars, full: x.full, sources: x.sources.map(({ n, section, whole, chunks, covers: c, text }) => ({ n, section, whole, chunks, chars: size(text), covers: c })) }));
  const dir = a.out ?? path.join(HERE, 'results/dev'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'context.jsonl'), [head, ...rows].map((r) => JSON.stringify(r) + '\n').join(''));
  const ask = items.filter((x) => x.question.action === 'answer'); const sizes = items.map((x) => x.chars).sort((x, y) => x - y);
  console.log(JSON.stringify({ questions: items.length, full: `${ask.filter((x) => x.full).length} из ${ask.length}`, notFull: ask.filter((x) => !x.full).map((x) => x.question.id), median: sizes[Math.floor(sizes.length / 2)], max: sizes.at(-1) }));
}
