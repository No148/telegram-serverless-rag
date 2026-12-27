// Сторож: фоновую задачу платформа не повторяет. Если она оборвалась, завершает ожидание, а в чат досылает записанный итог.
// Ставит lib/question.js. after: через сколько секунд. Любая ошибка чтения прерывает проверку до изменений, остаётся следующая.
import { now } from '../lib/clock.js';
import { deliver } from '../lib/delivery.js';
import { RECORD_MS, failed } from '../lib/question.js';
import { decide, decision, delivered, note, question, retry } from '../lib/store.js';

export default async function ({ id, after }) {
  const start = await now(); const q = await retry(() => question(id)); if (!q) return;
  const chat = q.channel === 'chat'; if (chat && await delivered(id)) return;
  const found = await decision(id); if (found && (!chat || found.delivered)) return; // delivered в самом итоге ставила прежняя версия
  const ans = found ?? (await decide(id, q, failed('interrupted'), start + RECORD_MS)).ans;
  const log = chat && ans ? await deliver(id, q, ans, { own: false }) : {};
  await note(id, 'watch', { at: q.at, channel: q.channel, after, ready: Boolean(found), ...log, total: (await now()) - q.at });
}
