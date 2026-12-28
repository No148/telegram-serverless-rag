// Кнопки «Полезно» и «Не помогло» под ответом в чате. Автора сверяет lib/rate.js. Повторная доставка нажатия ничего не меняет.
import { api } from 'sdk';
import { buttons, ratingOf } from '../lib/page.js';
import { rate } from '../lib/rate.js';
import { say } from '../lib/render.js';

const NOTE = { rated: 'rated', expired: 'rateExpired' };

export default async function ({ id, from, data, message }) {
  const lang = from.language_code === 'ru' ? 'ru' : 'en'; const pick = ratingOf(data);
  // Отвечаем на каждое нажатие, иначе на кнопке остаётся индикатор ожидания
  const answer = (key, l = lang) => api.answerCallbackQuery({ callback_query_id: id, ...(key && { text: say(l, key).plain }) }).catch((e) => console.error(e));
  if (!pick) return void (await answer());
  let r; try { r = await rate({ user: from.id, ...pick }); } catch (e) { console.error(e); return void (await answer('rateBroken')); }
  const told = answer(NOTE[r.state] ?? 'rateUnknown', r.lang);
  // Галочка на кнопке только подсказка. Не поставилась: оценка всё равно записана
  if (r.state === 'rated' && message) await api.editMessageReplyMarkup({ chat_id: message.chat.id, message_id: message.message_id, ...buttons(pick.id, r.lang, { rate: true, good: r.good }) }).catch(() => {});
  await told;
}
