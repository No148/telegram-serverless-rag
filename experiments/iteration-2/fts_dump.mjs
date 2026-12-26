// Полная выдача нашего BM25 для сверки с FTS5: 20 вопросов dev и 100 нагрузочных наборов слов.
//   node fts_dump.mjs --dev <файл разметки> && python fts_check.py
import fs from 'node:fs';
import path from 'node:path';
import { QUERIES } from '../iteration-0/tgcloud/lib/real_queries.js';
import { HERE, args, loadQuestions } from './data.mjs';
import { lexical, openCorpus, wordsOf } from './search.mjs';

const corpus = await openCorpus(); const out = [];
const queries = [...loadQuestions(args().dev).questions.map((q) => [q.id, q.question]), ...QUERIES.map((w, i) => [`load-${i}`, w.join(' ')])];
for (const [id, text] of queries) out.push({ id, words: wordsOf(text), hits: await lexical(corpus, text, Infinity) });
fs.mkdirSync(path.join(HERE, 'local'), { recursive: true });
fs.writeFileSync(path.join(HERE, 'local/bm25-full.json'), JSON.stringify(out));
console.log(`запросов ${out.length}`);
