// Часы и срок ожидания без таймеров. Date.now() стоит во время вычислений и
// сдвигается только после ввода-вывода, поэтому перед отметкой читаем cache.
import { cache } from 'sdk';

export const now = async () => { await cache.get('tick'); return Date.now(); };

/** Ждёт promise не дольше ms. Сам вызов не прерывается, мы лишь перестаём его ждать. */
export async function withDeadline(promise, ms) {
  let settled = false; let polls = 0;
  // Результат подписываем до первого await: иначе мгновенный отказ останется необработанным
  const work = promise.then((value) => ({ value }), (error) => ({ error })).then((r) => { settled = true; return r; });
  const end = (await now()) + ms;
  const timer = (async () => { while (!settled) { polls++; if ((await now()) >= end) return { timeout: true }; } return new Promise(() => {}); })();
  return { ...(await Promise.race([work, timer])), polls };
}
