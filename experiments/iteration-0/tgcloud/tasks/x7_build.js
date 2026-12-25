// Шаг 7. Заполнение. Номер части n приходит от scripts/run.mjs.
import { setup, buildText, buildVectors } from '../lib/hybrid.js';
import { now } from '../lib/clock.js';

export default async function ({ what, ver, size, cfg, step = 1024, n = 0 }) {
  await setup(cfg);
  const from = n * step + 1; const to = Math.min(size, from + step - 1); if (from > size) return { skip: true };
  const t = await now();
  const bytes = what === 'text' ? await buildText(ver, n, from, to) : await buildVectors(ver, size, cfg, from, to);
  return { what, ver, cfg: cfg?.join('-'), from, to, kb: Math.round(bytes / 1024), ms: (await now()) - t };
}
