// Прогон RRF по сохранённым спискам итерации 2. Корпус, векторы и ключи не нужны.
//   node fuse.mjs --dev <файл разметки> [--lists <папка со списками>] [--out <папка>]
// Пишет results/<набор вопросов>/rrf.jsonl: первой строкой параметры и хеши, дальше объединённые списки.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEPTH, K, fuseSections } from '../iteration-0/tgcloud/lib/rrf.js';
import { args, guard, isMain, loadQuestions, sha } from '../iteration-2/data.mjs';
import { evidence, placesOf } from '../iteration-2/metrics.mjs';
import { parseRun } from '../iteration-2/report.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LISTS = path.join(HERE, '../iteration-2/results/dev');
export const METHODS = ['bm25', 'bge'];
const CODE = ['../iteration-0/tgcloud/lib/rrf.js', '../iteration-2/metrics.mjs', 'fuse.mjs'];
/** Переводы строк не влияют: Git на Windows меняет их при выгрузке. */
export const codeSha = () => sha(CODE.map((f) => fs.readFileSync(path.join(HERE, f), 'utf8').replaceAll('\r\n', '\n')).join('\0'));

/** Читает списки двух методов и проверяет, что они получены на этих вопросах и на одном корпусе. */
export function loadLists(set, dir = LISTS) {
  const lists = Object.fromEntries(METHODS.map((m) => {
    const bytes = fs.readFileSync(guard(path.join(dir, `${m}.jsonl`))); const run = parseRun(bytes.toString('utf8'), set);
    if (run.head.method !== m) throw new Error(`${m}.jsonl: внутри метод ${run.head.method}`);
    return [m, { ...run, sha: sha(bytes) }];
  }));
  if (lists.bm25.head.corpus !== lists.bge.head.corpus) throw new Error('списки получены на разных корпусах');
  return lists;
}
export function run(set, lists) {
  const head = {
    kind: 'run', method: 'rrf', questions: set.name, corpus: lists.bm25.head.corpus, labels: set.labelsSha, translation: set.translationSha ?? null, code: codeSha(),
    params: { k: K, depth: DEPTH, tie: 'dense' }, lists: Object.fromEntries(METHODS.map((m) => [m, lists[m].sha])),
  };
  const rows = set.questions.map((q, i) => {
    const list = fuseSections(lists.bm25.rows[i].top, lists.bge.rows[i].top);
    return { id: q.id, places: placesOf(list.map((x, k) => ({ section: x.section, place: k + 1 })), evidence(q)), list };
  });
  return [head, ...rows].map((r) => JSON.stringify(r) + '\n').join('');
}

if (isMain(import.meta.url)) {
  const a = args(); const set = loadQuestions(a.dev); const text = run(set, loadLists(set, a.lists));
  const dir = a.out ?? path.join(HERE, 'results', set.name); const file = path.join(dir, 'rrf.jsonl');
  const before = fs.existsSync(file) ? sha(fs.readFileSync(file)) : null;
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, text);
  console.log(JSON.stringify({ method: 'rrf', questions: set.name, sha256: sha(text), repeat: before === null ? 'первый прогон' : before === sha(text) ? 'совпал' : 'ОТЛИЧАЕТСЯ' }));
}
