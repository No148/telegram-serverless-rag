// Сверяет первые 50 фрагментов векторного поиска стенда с простым расчётом в двойной точности.
//   node dense_check.mjs bge|qwen --dev <файл разметки> [--translation <файл>]
import { LOCAL, cached, loadCorpus } from './embed.mjs';
import { args, loadQuestions } from './data.mjs';
import { dense, openCorpus, putVectors } from './search.mjs';

const TIE = 1e-6; const a = args(); const [model] = a._;
const corpus = await openCorpus(); const { data, vectors } = loadCorpus(LOCAL, model, corpus.n); putVectors(vectors);
let worst = 0; const moved = []; const failed = []; const { name, questions } = loadQuestions(a.dev, a.translation);
for (const q of questions) {
  const v = cached(LOCAL, model, 'query', q.question); const plain = [];
  // Числа читаем прямо из файла, складываем по порядку, без разворота цикла и блоков
  for (let i = 0; i < corpus.n; i++) { let s = 0; for (let k = 0; k < v.length; k++) s += data.readFloatLE((i * v.length + k) * 4) * v[k]; plain.push([i + 1, s]); }
  const score = new Map(plain); const want = plain.sort((x, y) => y[1] - x[1] || x[0] - y[0]).slice(0, 50); const got = await dense(corpus, v);
  got.forEach(([id, s], i) => {
    worst = Math.max(worst, Math.abs(s - score.get(id)));
    if (id !== want[i][0]) (Math.abs(score.get(id) - want[i][1]) < TIE ? moved : failed).push(`${q.id}:${i + 1}`);
  });
  if (got.length !== 50) failed.push(`${q.id}: ${got.length} фрагментов`);
}
console.log(JSON.stringify({ model, questions: name, count: questions.length, worst, moved, failed }));
if (failed.length || worst > TIE) process.exitCode = 1;
