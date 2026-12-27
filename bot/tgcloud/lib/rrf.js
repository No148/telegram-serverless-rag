// Итерация 3. Объединение BM25 и dense по местам разделов. Чистая функция, одна для стенда и локального прогона.
// Правила записаны в experiments/iteration-3/README.md до первого прогона на вопросах.
export const K = 60; export const DEPTH = 20;

/** bm25 и dense: [[раздел, балл, номер лучшего фрагмента], …] по убыванию, баллы не используются.
 *  Возвращает до 40 разделов: { section, score, chunk, bm25, dense }, где bm25 и dense это { place, chunk } или null, chunk выбран для показа. */
export function fuseSections(bm25, dense) {
  const all = new Map();
  for (const [name, list] of [['bm25', bm25], ['dense', dense]]) list.slice(0, DEPTH).forEach(([section, , chunk], i) => {
    const x = all.get(section) ?? { section, score: 0, chunk: null, bm25: null, dense: null };
    if (x[name]) throw new Error(`раздел ${section} повторяется в списке ${name}`);
    x[name] = { place: i + 1, chunk }; x.score += 1 / (K + i + 1);
    all.set(section, x);
  });
  const at = (hit) => (hit ? hit.place : DEPTH + 1);
  // Фрагмент для показа из списка, где раздел выше, при равных местах из dense
  for (const x of all.values()) x.chunk = (at(x.bm25) < at(x.dense) ? x.bm25 : x.dense).chunk;
  // При равных баллах выше тот, кто выше в dense
  return [...all.values()].sort((a, b) => b.score - a.score || at(a.dense) - at(b.dense));
}
