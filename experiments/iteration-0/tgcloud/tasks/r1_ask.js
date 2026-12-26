// Итерации 2 и 3. Сверка стенда с локальным прогоном без Mini App. Замером endpoint не считается.
// Тексты не возвращает: ответы попадают в репозиторий. Вместо них SHA-256 текстов первых пяти разделов hybrid.
import { ask } from '../lib/ask.js';
import { sha256 } from '../lib/real.js';

export default async function ({ ver, num, saved = false }) {
  const { texts, ...r } = await ask({ ver, num, saved });
  return { ...r, textSha: await Promise.all(texts.hybrid.map((t) => sha256(t ?? ''))) };
}
