// Поиск по словам среди 20 учебных фрагментов. Для каждого найденного сохраняем
// балл и совпавшие слова, чтобы страница могла объяснить результат.
import { invert, tokenize, idf, partial } from './bm25.js';
import { DOCS } from './corpus20.js';

export function lexical(question, limit = 3) {
  const ix = invert(DOCS); const hits = new Map();
  for (const word of new Set(tokenize(question))) {
    const p = ix.post.get(word); if (!p) continue;
    const w = idf(ix.n, p.size);
    for (const [id, tf] of p) {
      const h = hits.get(id) ?? { id, score: 0, words: [] };
      h.score += partial(w, tf, ix.len.get(id), ix.avgdl); h.words.push(word); hits.set(id, h);
    }
  }
  return [...hits.values()].sort((a, b) => b.score - a.score || a.id - b.id).slice(0, limit)
    .map((h, i) => ({ place: i + 1, title: DOCS[h.id - 1][1], text: DOCS[h.id - 1][2], score: Math.round(h.score * 1000) / 1000, words: h.words }));
}
