// Кнопка под сообщением бота, которая открывает разбор вопроса в Mini App.
import * as secrets from './secrets.js'; // через *: в старом файле строки SITE_URL может не быть, бот тогда работает без кнопки

const TEXT = { ru: 'Почему этот результат?', en: 'Why this result?' };
/** Только https и без параметров: неверный адрес Telegram отверг бы вместе со всем сообщением. */
export const siteOf = (url) => (/^https:\/\/[\w-]+(\.[\w-]+)+(\/[\w./-]*)?$/.test(url ?? '') ? url.replace(/\/*$/, '/') : null);
const site = siteOf(secrets.SITE_URL);

/** Поля сообщения с кнопкой. Правка без них убирает кнопку, поэтому добавляем их к каждой отправке и правке. */
export const whyButton = (id, lang) => (site ? { reply_markup: { inline_keyboard: [[{ text: TEXT[lang], web_app: { url: `${site}?q=${id}` } }]] } } : {});
