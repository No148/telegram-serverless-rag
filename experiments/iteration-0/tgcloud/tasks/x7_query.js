// Шаг 7. Несколько запросов подряд в одном запуске. Первый идёт с непрогретым кодом.
import { search } from '../lib/hybrid.js';

export default async function ({ cfg, ver, per = 10, n = 0, part, reads }) {
  if (part !== undefined) n = part;
  const rows = []; let right = 0; let hash = 0;
  for (let k = 0; k < per; k++) {
    const r = await search({ i: n * per + k, cfg, ver, reads }); right += r.right;
    for (const c of r.order) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) | 0;
    rows.push([r.ms.prep, r.ms.bm25, r.ms.read, r.ms.cos, r.ms.rrf, r.ms.docs, r.ms.total]);
  }
  return { cfg: cfg.join('-'), ver, right, hash, rows };
}
