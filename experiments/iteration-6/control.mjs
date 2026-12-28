// Контрольный прогон поиска: BM25, bge-m3 и RRF на 60 вопросах с настройками итераций 2 и 3.
//   HOLDOUT=open node control.mjs list  --dev <файл разметки>   только id и текст вопросов, для разметки типов
//   HOLDOUT=open node control.mjs run   --dev <файл разметки>   пишет results/<набор>/{bm25,bge,rrf}.jsonl
// Без полной разметки типов поиск не запускается: метки ставим до просмотра выдачи. Векторы вопросов заранее получает iteration-2/embed.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { args, isMain, loadQuestions, sha } from '../iteration-2/data.mjs';
import * as fuse from '../iteration-3/fuse.mjs';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
/** identifier: только имя или код ошибки. natural: задача без имени. mixed: имя вместе с вопросом. */
export const TYPES = ['identifier', 'natural', 'mixed'];

/** { id, type, why? } на каждый вопрос набора, без пропусков и лишних. */
export function loadTypes(set, file = path.join(HERE, 'data', `types-${set.name}.jsonl`)) {
  const bytes = fs.readFileSync(file); const rows = bytes.toString('utf8').trim().split('\n').map((l) => JSON.parse(l));
  const bad = rows.find((r) => !TYPES.includes(r.type)); if (bad) throw new Error(`${bad.id}: неизвестный тип ${bad.type}`);
  if (JSON.stringify(rows.map((r) => r.id)) !== JSON.stringify(set.questions.map((q) => q.id))) throw new Error('метки типов не совпали с набором вопросов');
  return { byId: new Map(rows.map((r) => [r.id, r.type])), sha: sha(bytes) };
}
/** Настройки те же, если хеш кода поиска совпал с прогоном на отладочных вопросах. */
export function sameSettings(text, method, dir = fuse.LISTS) {
  const head = (t) => JSON.parse(t.split('\n', 1)[0]); const now = head(text); const then = head(fs.readFileSync(path.join(dir, `${method}.jsonl`), 'utf8'));
  for (const key of ['method', 'corpus', 'code', 'params', 'vectors']) if (JSON.stringify(now[key]) !== JSON.stringify(then[key])) throw new Error(`${method}: отличается ${key}, настройки изменились после отладки`);
}
/** Результат контрольного прогона не перезаписываем: другой результат означает, что что-то изменилось. */
export function publish(file, text) {
  if (fs.existsSync(file)) { if (fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n') !== text) throw new Error(`${path.basename(file)} уже есть и отличается`); return 'совпал'; }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return 'записан';
}

if (isMain(import.meta.url)) {
  const a = args(); const [command] = a._; const set = loadQuestions(a.dev); const dir = a.out ?? path.join(HERE, 'results', set.name);
  if (command === 'list') for (const q of set.questions) console.log(`${q.id}\t${q.question}`);
  else if (command === 'run') {
    const types = loadTypes(set, a.types); const { openCorpus, run } = await import('../iteration-2/search.mjs'); const corpus = await openCorpus();
    for (const method of fuse.METHODS) { const text = await run({ method, set, corpus }); sameSettings(text, method); console.log(method, publish(path.join(dir, `${method}.jsonl`), text)); }
    console.log('rrf', publish(path.join(dir, 'rrf.jsonl'), fuse.run(set, fuse.loadLists(set, dir))), 'типы', types.sha);
  } else throw new Error('команда: list или run');
}
