// Кому отвечает ассистент. Одно правило для чата и Mini App. Режим лежит в kv без срока, меняет его tasks/access.js без выкладки кода.
//   access  { mode, guests }  owner: только владелец, list: ещё и гости из списка, public: все. Нет записи или она испорчена: owner
// Проверяем только новые вопросы. Принятый вопрос автор дочитывает и после закрытия доступа, чужие отсекает сверка автора в question.js.
import { kv } from 'sdk';
import { OWNER_ID } from './secrets.js';

const KEY = 'access'; export const MODES = ['owner', 'list', 'public'];
const isId = (x) => Number.isSafeInteger(x) && x > 0;
const owner = Number(OWNER_ID); export const configured = isId(owner);
const parse = (raw) => (MODES.includes(raw?.mode) && Array.isArray(raw.guests) && raw.guests.every(isId) ? raw : { mode: 'owner', guests: [] });

/** user: числовой ID, который подтвердил Telegram. Владелец от kv не зависит.
 *  Режим читаем согласованно: обычное чтение после закрытия доступа ещё какое-то время пропускало бы новые вопросы.
 *  Таких чтений платформа даёт ограниченное число, поэтому latest: false берём там, где ответ только показывают.
 *  Сбой чтения бросает ошибку, а не отвечает «закрыто»: по closed приложение забывает отправленный вопрос. */
export async function allowed(user, latest = true) {
  if (!configured || !isId(user)) return false; if (user === owner) return true;
  const { mode, guests } = parse(await kv.get(KEY, { consistent: latest })); return mode === 'public' || (mode === 'list' && guests.includes(user));
}
/** Показать или изменить. ID гостей наружу не возвращаем, только их число. Опечатка в имени поля это ошибка: иначе доступ остался бы открытым незаметно. */
export async function access({ mode, add, remove, ...rest } = {}) {
  if (Object.keys(rest).length) throw new Error(`неизвестное поле ${Object.keys(rest).join(', ')}, можно mode, add и remove`);
  if (mode !== undefined && !MODES.includes(mode)) throw new Error(`режим: ${MODES.join(', ')}`);
  for (const id of [add, remove]) if (id !== undefined && !isId(id)) throw new Error('гость: нужен числовой Telegram ID');
  let raw = await kv.get(KEY, { consistent: true }); const show = (x) => ({ mode: x.mode, guests: x.guests.length });
  if ([mode, add, remove].every((x) => x === undefined)) return show(parse(raw));
  for (let left = 5; left; left--) {
    const was = parse(raw); const next = { mode: mode ?? was.mode, guests: [...new Set([...was.guests, ...(add ? [add] : [])])].filter((id) => id !== remove) };
    const r = await kv.compareAndSwap(KEY, raw, next); if (r.ok) return show(next); raw = r.value ?? null;
  }
  throw new Error('запись меняют одновременно, повторите');
}
