// Итерация 2. Сверка стенда с локальным прогоном без Mini App. Тексты не возвращает. Замером endpoint не считается.
import { ask } from '../lib/ask.js';

export default async function ({ ver, num, saved = false }) {
  const { texts, ...r } = await ask({ ver, num, saved });
  return r;
}
