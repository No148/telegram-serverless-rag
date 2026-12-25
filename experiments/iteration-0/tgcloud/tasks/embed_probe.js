// Шаг 5. Эмбеддинги: формат ответа, время и простая проверка смысла.
import { embed } from '../lib/embed.js';
import { now } from '../lib/clock.js';

const TEXTS = ['Бот получил ошибку при рассылке. Где узнать, сколько ждать?', 'retry_after: number of seconds left to wait before the request can be repeated', 'Use this method to send photos'];
const norm = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0));
const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0) / norm(a) / norm(b);

export default async function ({ model, times = 5 }) {
  const t0 = await now();
  const r = await embed(model, TEXTS);
  const first = (await now()) - t0;
  const ms = [];
  for (let i = 0; i < times; i++) { const t = await now(); await embed(model, [`${TEXTS[0]} ${i}`]); ms.push((await now()) - t); }
  const [q, good, bad] = r.vectors;
  return { model, dim: q.length, norm: +norm(q).toFixed(4), related: +cos(q, good).toFixed(3), unrelated: +cos(q, bad).toFixed(3), bytes: r.bytes, keys: r.keys, first, ms };
}
