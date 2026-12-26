// Итерация 2. Список разделов из выдачи фрагментов. Правило то же, что в experiments/iteration-2/metrics.mjs,
// совпадение двух реализаций проверяет test.mjs.
export const SHOWN = 20;

/** chunk_id = раздел:порядок:хеш, сам раздел тоже содержит двоеточие. */
export const sectionOf = (chunkId) => chunkId.split(':').slice(0, -2).join(':');
/** ranked: [[номер фрагмента, балл], …] по убыванию. Возвращает [[раздел, балл, номер лучшего фрагмента], …]. */
export function toSections(ranked, sectionByChunk, limit = SHOWN) {
  const seen = new Set(); const out = [];
  for (const [chunk, score] of ranked) {
    const section = sectionByChunk(chunk);
    if (seen.has(section)) continue;
    seen.add(section); out.push([section, score, chunk]);
    if (out.length === limit) break;
  }
  return out;
}
