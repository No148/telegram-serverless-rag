// Правила оценки. Чистые функции без файлов и сети. После первого прогона на dev не меняются.
export const SHOWN = 20; // разделов в сохранённом списке и кандидатов для RRF
export const DEPTHS = [50, 100, 200];

/** chunk_id = раздел:порядок:хеш, сам раздел тоже содержит двоеточие. */
export function sectionOf(chunkId) {
  const parts = chunkId.split(':');
  if (parts.length < 3) throw new Error(`неожиданный chunk_id ${chunkId}`);
  return parts.slice(0, -2).join(':');
}
/** ranked: [[номер фрагмента, балл], …] по убыванию балла. От раздела остаётся первый встреченный фрагмент. */
export function groupSections(ranked, sectionByChunk) {
  const seen = new Set(); const out = [];
  for (const [chunk, score] of ranked) {
    const section = sectionByChunk(chunk);
    if (seen.has(section)) continue;
    seen.add(section); out.push({ place: out.length + 1, section, score, chunk });
  }
  return out;
}
export const evidence = (q) => [...new Set(q.facts.flatMap((f) => f.evidence.map((e) => e.section_id)))];
/** Место каждого раздела из evidence в полном списке. null: раздела в списке нет. */
export function placesOf(list, sections) {
  const at = new Map(list.map((x) => [x.section, x.place]));
  return Object.fromEntries(sections.map((s) => [s, at.get(s) ?? null]));
}
/** Число разделов, которое набирается из первых N фрагментов. */
export const sectionsAt = (ranked, sectionByChunk, depth) => new Set(ranked.slice(0, depth).map(([c]) => sectionByChunk(c))).size;

/** Метрики одного вопроса с ответом. places из прогона. Без записи или с ошибкой это промах. */
export function scoreQuestion(q, row) {
  const place = (s) => {
    if (!row || row.error) return Infinity;
    if (!Object.hasOwn(row.places, s)) throw new Error(`${q.id}: в прогоне нет места раздела ${s}, нужен новый прогон с этой разметкой`);
    return row.places[s] ?? Infinity;
  };
  const best = Math.min(...evidence(q).map(place));
  return {
    id: q.id, lang: q.lang, type: q.type, facts: q.facts.length, place: Number.isFinite(best) ? best : null,
    hit5: best <= 5, rr10: best <= 10 ? 1 / best : 0, hit20: best <= 20,
    all5: q.facts.every((f) => f.evidence.some((e) => place(e.section_id) <= 5)),
  };
}
const count = (rows, key) => rows.filter((r) => r[key]).length;
/** Знаменатель равен числу вопросов с ответом, отказы в него не входят. */
export function summarize(questions, rows) {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const scored = questions.filter((q) => q.action === 'answer').map((q) => scoreQuestion(q, byId.get(q.id)));
  const split = (key) => Object.fromEntries([...new Set(scored.map((r) => r[key]))].map((v) => { const part = scored.filter((r) => r[key] === v); return [v, { n: part.length, hit5: count(part, 'hit5'), hit20: count(part, 'hit20') }]; }));
  const many = scored.filter((r) => r.facts > 1);
  return {
    n: scored.length, hit5: count(scored, 'hit5'), hit20: count(scored, 'hit20'), all5: count(scored, 'all5'),
    mrr10: scored.reduce((s, r) => s + r.rr10, 0) / scored.length,
    lang: split('lang'), type: split('type'), many: { n: many.length, all5: count(many, 'all5'), ids: many.filter((r) => r.all5).map((r) => r.id) }, scored,
  };
}
/** Правило выбора модели: разница в 2 вопроса по Hit@5 решает, иначе остаётся bge. */
export const chooseModel = (hit5) => (Math.abs(hit5.bge - hit5.qwen) >= 2 && hit5.qwen > hit5.bge ? 'qwen' : 'bge');
/** Пересечение двух методов: сколько вопросов нашли оба, один из них или ни один. */
export function overlap(a, b, key) {
  const other = new Map(b.scored.map((r) => [r.id, r[key]])); const out = { both: [], onlyA: [], onlyB: [], none: [] };
  for (const r of a.scored) out[r[key] ? (other.get(r.id) ? 'both' : 'onlyA') : (other.get(r.id) ? 'onlyB' : 'none')].push(r.id);
  return out;
}
