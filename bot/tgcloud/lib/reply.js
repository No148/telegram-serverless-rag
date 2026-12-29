// Разбор текста модели: статус и номера источников. Ссылок модель не пишет, их ставит бот по номерам.
// Прогон итерации 4 оценён прежней версией разбора, она лежит в experiments/iteration-4/reply.mjs.
import { SECTIONS } from './context.js';
import { SYSTEM } from './llm_request.js';

const STATUS = /^[\s*_`#]*STATUS\s*:[\s*_`]*([a-z]*)([^\n]*)(?:\n|$)/i;
// Код в обратных кавычках не трогаем: `result[1]` это не ссылка на источник
const CODE = /(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g;
// [1], [1, 2] и вид 【1†source】, которым пользуется gpt-oss
const ONE = String.raw`(?:\[\s*([1-9]\d?(?:\s*,\s*[1-9]\d?)*)\s*\]|【\s*([1-9]\d?)[^】\n]*】)`;
const CITE = new RegExp(String.raw`([ \t]*)${ONE}`, 'g');
// Кавычки, внутри которых только номера: `[4]`, `[1][2]`, `[1], [2]`
const ONLY_CITES = new RegExp(String.raw`^\s*${ONE}(?:[\s,;]*${ONE})*\s*$`);

/** Делит текст на куски: { code: true, text } или { code: false, text }. */
export function segments(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(CODE)) { if (m.index > at) out.push({ code: false, text: text.slice(at, m.index) }); out.push({ code: true, text: m[0] }); at = m.index + m[0].length; }
  if (at < text.length) out.push({ code: false, text: text.slice(at) });
  return out;
}
const inner = (code) => code.replace(/^`+|`+$/g, '');
// Имена вида sendPhoto и chat_id. Одиночные слова не сверяем: это могут быть значения и примеры
const namesIn = (text) => (text.match(/[A-Za-z_]\w*/g) ?? []).filter((x) => /[A-Za-z\d]_+[A-Za-z\d]|[a-z\d][A-Z]/.test(x));
/** Имена в обратных кавычках, которых нет ни в одном из текстов known, не больше пяти. Регистр важен.
 *  known: фрагменты, переданные модели, и вопрос. Настоящее имя не к месту так не найти. */
export function unknownNames(text, known) {
  const seen = new Set(known.flatMap(namesIn));
  return [...new Set(segments(text).filter((s) => s.code).flatMap((s) => namesIn(inner(s.text))))].filter((x) => !seen.has(x)).slice(0, 5);
}
const words = (text) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const RULE = words(SYSTEM.split('\n').find((line) => line.startsWith('1.')));

/** Хвост строки статуса: повтор инструкции отбрасываем, начало ответа сохраняем.
 *  Модели писали «STATUS: answer part» и «STATUS: answer if the excerpts answer the question at least in part». */
function isEcho(tail) {
  const t = words(tail);
  return !t.trim() || RULE.includes(t) || /^ (if|or|because|since) .*\bexcerpts?\b/.test(t) || /^ partial(ly)? (answer )?$/.test(t);
}
function splitStatus(source) {
  // Не показываем ошибочный служебный заголовок как ответ на вопрос.
  // Не угадываем answer/none и оставляем обычные «Yes» и «No» в самом тексте.
  const flag = source.match(/^[*_`# \t]*STATUS[ \t]*:[*_` \t]*(yes|no)[*_` \t]*(?:\n|$)/i);
  if (flag) return { status: null, body: source.slice(flag[0].length).trim() };
  const head = source.match(STATUS); if (!head) return { status: null, body: source };
  const word = head[1].toLowerCase(); const known = ['answer', 'none'].includes(word);
  const tail = (known ? head[2] : head[1] + head[2]).replace(/^[*_`]+/, '').trim(); const rest = source.slice(head[0].length).trim();
  return { status: known ? word : null, body: isEcho(tail) ? rest : `${tail.replace(/^[.,:;-]+\s*/, '')}\n${rest}`.trim() };
}

/** count: сколько источников было передано.
 *  Возвращает status (null, если статуса нет или он неизвестен), текст с номерами вида [1][2], номера по порядку появления и отброшенные номера. */
export function parseReply(raw, count = SECTIONS) {
  const { status, body: found } = splitStatus(String(raw ?? '').replaceAll('\r\n', '\n').trim()); const cited = []; const dropped = [];
  const body = segments(found).map((s) => (s.code && ONLY_CITES.test(inner(s.text)) ? inner(s.text) : s.text)).join('');
  const text = segments(body).map((s) => (s.code ? s.text : s.text.replace(CITE, (_, space, many, one) => {
    const good = [];
    for (const n of (many ?? one).split(',').map(Number)) (n >= 1 && n <= count ? good : dropped).push(n);
    for (const n of good) if (!cited.includes(n)) cited.push(n);
    return good.length ? space + good.map((n) => `[${n}]`).join('') : '';
  }))).join('').trim();
  return { status, text, cited, dropped, urls: /https?:\/\/|\bt\.me\//i.test(body) };
}
