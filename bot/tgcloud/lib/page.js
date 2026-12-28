// Кнопки под сообщением бота: разбор вопроса в Mini App и оценка ответа.
import * as secrets from './secrets.js'; // через *: в старом файле строки SITE_URL может не быть, бот тогда работает без кнопки разбора

const TEXT = { ru: { why: 'Почему этот результат?', good: 'Полезно', bad: 'Не помогло' }, en: { why: 'Why this result?', good: 'Helpful', bad: 'Not helpful' } };
/** Только https и без параметров: неверный адрес Telegram отверг бы вместе со всем сообщением. */
export const siteOf = (url) => (/^https:\/\/[\w-]+(\.[\w-]+)+(\/[\w./-]*)?$/.test(url ?? '') ? url.replace(/\/*$/, '/') : null);
const site = siteOf(secrets.SITE_URL);

/** Поля сообщения с кнопками. Правка без них убирает кнопки, поэтому добавляем их к каждой отправке и правке.
 *  rate: показать оценку, она появляется вместе с ответом. good: уже выбранная оценка. */
export function buttons(id, lang, { rate = false, good = null } = {}) {
  const t = TEXT[lang]; const mark = (value, label) => ({ text: good === value ? `✓ ${label}` : label, callback_data: `r:${id}:${Number(value)}` });
  const rows = [site && [{ text: t.why, web_app: { url: `${site}?q=${id}` } }], rate && [mark(true, t.good), mark(false, t.bad)]].filter(Boolean);
  return rows.length ? { reply_markup: { inline_keyboard: rows } } : {};
}
/** Обратно из callback_data. null: данные не наши. */
export function ratingOf(data) { const m = /^r:([0-9a-f]{32}):([01])$/.exec(data ?? ''); return m && { id: m[1], good: m[2] === '1' }; }
