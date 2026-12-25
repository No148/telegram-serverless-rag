// Ставит в очередь развёрнутую задачу шага 7. many повторяет её с шагом every секунд.
import { tasks } from 'sdk';

export default async function ({ task, input = {}, many = 1, every = 0, first = 0 }) {
  let queued = 0; // не больше 10 вызовов за запуск, поэтому отказы возвращаем, а не повторяем здесь
  const failed = [];
  for (let k = 0; k < Math.min(many, 10); k++) try { await tasks.enqueue(task, { ...input, k }, { delay: first + k * every }); queued++; } catch (e) { failed.push(k); }
  return { queued, failed };
}
