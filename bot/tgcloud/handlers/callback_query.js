// Кнопки «Полезно» и «Не помогло» под ответом в чате. Автора сверяет lib/rate.js. Он же отбрасывает повторную доставку старого нажатия.
import { api } from 'sdk';
import { buttons, ratingOf } from '../lib/page.js';
import { rate } from '../lib/rate.js';
import { say } from '../lib/render.js';
import { report } from '../lib/store.js';

const NOTE = { rated: 'rated', expired: 'rateExpired' };

export default async function ({ id, from, data, message }, ctx) {
  const lang = from.language_code === 'ru' ? 'ru' : 'en'; const pick = ratingOf(data);
  // Отвечаем на каждое нажатие, иначе на кнопке остаётся индикатор ожидания
  const answer = (key, l = lang) => api.answerCallbackQuery({ callback_query_id: id, ...(key && { text: say(l, key).plain }) }).catch(report);
  if (!pick) return void (await answer());
  let r; try { r = await rate({ user: from.id, ...pick, update: ctx.update.update_id }); } catch (e) { report(e); return void (await answer('rateBroken')); }
  const told = answer(NOTE[r.state] ?? 'rateUnknown', r.lang);
  // Галочка на кнопке только подсказка. Не поставилась: оценка всё равно записана. Повтор старого нажатия её не трогает
  if (r.state === 'rated' && !r.repeated && message) await api.editMessageReplyMarkup({ chat_id: message.chat.id, message_id: message.message_id, ...buttons(pick.id, r.lang, { rate: true, good: r.good }) }).catch(() => {});
  await told;
}
