// Разбор текста модели в том виде, в котором оценивали прогон 26 декабря 2026 года. Не менять: от него зависят
// опубликованные таблицы. Бот пользуется исправленным разбором из bot/tgcloud/lib/reply.js.
import { SECTIONS } from '../../bot/tgcloud/lib/context.js';

const STATUS = /^[\s*_`]*STATUS\s*:\s*(answer|none)[\s*_`.]*(?:\n|$)/i;
// Код в обратных кавычках не трогаем: `result[1]` это не ссылка на источник
const CODE = /(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g;
// [1], [1, 2] и вид 【1†source】, которым пользуется gpt-oss
const CITE = /([ \t]*)(?:\[\s*([1-9]\d?(?:\s*,\s*[1-9]\d?)*)\s*\]|【\s*([1-9]\d?)[^】\n]*】)/g;

/** Делит текст на куски: { code: true, text } или { code: false, text }. */
export function segments(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(CODE)) { if (m.index > at) out.push({ code: false, text: text.slice(at, m.index) }); out.push({ code: true, text: m[0] }); at = m.index + m[0].length; }
  if (at < text.length) out.push({ code: false, text: text.slice(at) });
  return out;
}

/** count: сколько источников было передано.
 *  Возвращает status (null, если строки статуса нет), текст с номерами вида [1][2], номера по порядку появления и отброшенные номера. */
export function parseReply(raw, count = SECTIONS) {
  const source = String(raw ?? '').replaceAll('\r\n', '\n').trim(); const head = source.match(STATUS);
  const body = head ? source.slice(head[0].length).trim() : source; const cited = []; const dropped = [];
  const text = segments(body).map((s) => (s.code ? s.text : s.text.replace(CITE, (_, space, many, one) => {
    const good = [];
    for (const n of (many ?? one).split(',').map(Number)) (n >= 1 && n <= count ? good : dropped).push(n);
    for (const n of good) if (!cited.includes(n)) cited.push(n);
    return good.length ? space + good.map((n) => `[${n}]`).join('') : '';
  }))).join('').trim();
  return { status: head ? head[1].toLowerCase() : null, text, cited, dropped, urls: /https?:\/\/|\bt\.me\//i.test(body) };
}
