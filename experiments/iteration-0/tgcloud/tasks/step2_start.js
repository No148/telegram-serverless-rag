// Шаг 2. Ставит развёрнутые задачи в очередь. Не больше 10 постановок за запуск.
import { tasks } from 'sdk';

const plans = {
  // 10 запусков с шагом 1 с
  seq: Array.from({ length: 10 }, (_, n) => ['isolate', { n }, 1 + n]),
  // 5 одновременных, каждый занят около 0,3 с
  conc: Array.from({ length: 5 }, (_, n) => ['isolate', { n, holdIterations: 3e8 }, 2]),
  // простой 1, 5 и 15 минут между соседними
  idle: [0, 60, 360, 1260].map((d, n) => ['isolate', { n }, d]),
  wall: [['limits', { kind: 'wall', steps: 2000 }, 0]],
  limits: [['limits', { kind: 'cpu', steps: 40 }, 0], ['limits', { kind: 'mem', steps: 32 }, 5]],
};

export default async function ({ plan, runId }) {
  for (const [name, input, delay] of plans[plan]) await tasks.enqueue(name, { ...input, runId }, { delay });
  return { plan, runId, queued: plans[plan].length };
}
