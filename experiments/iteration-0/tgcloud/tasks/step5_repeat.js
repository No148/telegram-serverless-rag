// Шаг 5. Повтор обеих серий по 20 попыток (по очереди, чтобы не мешали друг другу) и файлов.
import { tasks } from 'sdk';

export default async function ({ runId }) {
  let d = 0;
  for (const part of [0, 1, 2, 3]) for (const hang of ['embedding', 'generation']) { await tasks.enqueue('hang_series', { runId, hang, part }, { delay: d }); d += 11; }
  await tasks.enqueue('files', { runId, mb: 5 }, { delay: d }); await tasks.enqueue('files', { runId, mb: 10 }, { delay: d + 8 });
  return { queued: 10, lastsSec: d + 20 };
}
