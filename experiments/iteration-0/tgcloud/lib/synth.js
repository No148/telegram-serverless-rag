// Искусственный корпус из фиксированного начального числа. Слова распределены
// по Ципфу, длина фрагмента 30–180 слов, около 3% слов — идентификаторы.
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const VOCAB = 4000; const IDENTS = 800;
const cdf = new Float64Array(VOCAB);
{ let s = 0; for (let i = 0; i < VOCAB; i++) cdf[i] = s += 1 / (i + 2.7); for (let i = 0; i < VOCAB; i++) cdf[i] /= s; }
export function word(r) {
  if (r() < 0.03) return `param_${Math.floor(r() * IDENTS)}_id`;
  const u = r(); let lo = 0, hi = VOCAB - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cdf[m] < u) lo = m + 1; else hi = m; }
  return `w${lo}`;
}
/** Слова фрагмента. Каждый фрагмент получает своё число, поэтому части можно строить отдельно. */
export function chunk(version, id) {
  const r = rng(version * 1000003 + id * 7919); const n = 30 + Math.floor(r() * 151);
  return Array.from({ length: n }, () => word(r));
}
/** Запросы из 4–8 слов, в каждом третьем есть идентификатор. */
export function queries(count, seed = 42) {
  const r = rng(seed);
  return Array.from({ length: count }, (_, i) => {
    const q = Array.from({ length: 4 + Math.floor(r() * 5) }, () => word(r));
    if (i % 3 === 0) q.push(`param_${Math.floor(r() * IDENTS)}_id`);
    return [...new Set(q)];
  });
}
