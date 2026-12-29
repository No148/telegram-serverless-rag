// Тексты сообщений. Чистые функции. Каждая возвращает html и plain: второй отправляем, если Telegram не принял разметку.
// Ссылки ставит только этот модуль, по номерам источников. Адреса из текста модели остаются некликабельными.
import { segments } from './reply.js';

// Числа и дату в приветствии сверяет test/bot.mjs: лимит из budget.js, срок из store.js, документация из итерации 1.
const REPO = 'https://github.com/No148/telegram-serverless-rag';
const TEXT = {
  ru: {
    start: 'Задайте вопрос о Telegram Bot API по-русски или по-английски, и я отвечу по официальной документации со ссылками на разделы.\n\nСначала пришлю найденные разделы, через несколько секунд заменю их коротким ответом. Каждый вопрос рассматриваю отдельно.\n\nВопрос уходит во внешний сервис Cloudflare Workers AI: там работают модели поиска и ответа. Не присылайте токены и личные данные. Модель может ошибиться, проверяйте ответ по ссылке.\n\n• До 10 новых вопросов в сутки, вместе с Mini App. Лимит обновляется в 00:00 UTC.\n• Вопрос и ответ хранятся на сервере бота сутки.\n• Документация: Bot API 10.5 на 28 декабря 2026 года.\n\n' + `Бот работает на Telegram Serverless. Код и статьи: ${REPO}\nКакие данные хранит бот: ${REPO}/blob/main/PRIVACY.md`,
    textOnly: 'Напишите вопрос текстом, например: что делать, если бот получил retry_after?',
    tooLong: 'Вопрос слишком длинный. Сократите его до 1000 знаков.',
    personal: 'Вы исчерпали личный лимит вопросов в чате и Mini App. Новые вопросы доступны с 00:00 UTC.',
    closed: 'Доступ сейчас ограничен, новые вопросы бот не принимает. Попробуйте позже.',
    broken: 'Не получилось обработать вопрос. Попробуйте ещё раз.',
    nothing: 'Ничего не нашлось. Добавьте имя метода или код ошибки, например retry_after или 429.',
    noDense: 'Поиск по смыслу сейчас недоступен, искал только по словам.',
    rated: 'Спасибо, оценка сохранена.', rateExpired: 'Оценить ответ можно в течение суток после вопроса.', rateUnknown: 'Этот ответ оценить нельзя.', rateBroken: 'Не получилось сохранить оценку. Попробуйте ещё раз.',
    wait: 'Нашёл разделы, готовлю короткий ответ…',
    failed: 'Подготовить ответ не удалось. Подходящие разделы:',
    limited: 'Общий лимит ответов бота на сегодня исчерпан, он обновится в 00:00 UTC. Подходящие разделы:',
    sources: 'Источники:', near: 'Похожие разделы, но ответа в них может не быть:', unsourced: 'Модель не указала источник, проверьте ответ по разделам:', unknown: 'Этого нет в тексте, по которому отвечала модель, возможна ошибка:',
  },
  en: {
    start: 'Ask a question about the Telegram Bot API in English or Russian, and I will answer from the official docs with links to the sections.\n\nFirst I send the sections I found, then replace them with a short answer in a few seconds. I treat each question on its own.\n\nYour question goes to an external service, Cloudflare Workers AI, which runs the search and answer models. Do not send tokens or personal data. The model can be wrong, so check the answer against the link.\n\n• Up to 10 new questions a day, shared with the Mini App. The limit resets at 00:00 UTC.\n• The bot’s server keeps each question and answer for 24 hours.\n• Documentation: Bot API 10.5 as of December 28, 2026.\n\n' + `The bot runs on Telegram Serverless. Code and articles: ${REPO}\nWhat data the bot stores: ${REPO}/blob/main/PRIVACY.md`,
    textOnly: 'Send your question as text, for example: what should I do about retry_after?',
    tooLong: 'The question is too long. Please keep it under 1000 characters.',
    personal: 'You’ve reached your daily question limit across chat and the Mini App. You can ask again at 00:00 UTC.',
    closed: 'Access is limited right now, so the bot isn’t taking new questions. Please try again later.',
    broken: 'Something went wrong with this question. Please try again.',
    nothing: 'Nothing found. Add a method name or an error code, for example retry_after or 429.',
    noDense: 'Search by meaning is unavailable right now, so I only matched words.',
    rated: 'Thanks, your rating is saved.', rateExpired: 'You can rate an answer within 24 hours of asking.', rateUnknown: 'This answer can’t be rated.', rateBroken: 'Couldn’t save your rating. Please try again.',
    wait: 'Found some sections, preparing a short answer…',
    failed: 'I could not prepare an answer. Sections that may help:',
    limited: 'The bot’s shared answer limit for today is used up. It resets at 00:00 UTC. Sections that may help:',
    sources: 'Sources:', near: 'Similar sections, but they may not have the answer:', unsourced: 'The model gave no source, so check the answer against these sections:', unknown: 'Not in the text the model was given, so it may be wrong:',
  },
};
const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const both = (text) => ({ html: escape(text), plain: text });
const join = (...parts) => { const list = parts.filter(Boolean); return { html: list.map((p) => p.html).join('\n\n'), plain: list.map((p) => p.plain).join('\n\n') }; };

/** sources: [{ n, title, url }]. */
const listOf = (heading, sources) => ({
  html: [escape(heading), ...sources.map((s) => `[${s.n}] <a href="${escape(s.url)}">${escape(s.title)}</a>`)].join('\n'),
  plain: [heading, ...sources.map((s) => `[${s.n}] ${s.title}: ${s.url}`)].join('\n'),
});

/** Текст модели в HTML: код, жирный, пункты списка и ссылки на месте номеров источников. */
export function markup(text, sources) {
  const kept = []; const keep = (html) => `\u0000${kept.push(html) - 1}\u0000`;
  const code = (body) => keep(`<code>${escape(body)}</code>`);
  const raw = segments(text.replaceAll('\u0000', '')).map((s) => (s.code ? code(s.text.replace(/^`+ ?| ?`+$/g, '')) : s.text
    .replace(/(?:https?:\/\/|\bwww\.|\bt\.me\/)[^\s<>()[\]\u0000]+/gi, (url) => code(url))
    .replace(/\[(\d+)\]/g, (whole, n) => { const s = sources.find((x) => x.n === Number(n)); return s ? keep(`<a href="${escape(s.url)}">[${n}]</a>`) : whole; }))).join('');
  return escape(raw).replace(/^[ \t]*[*-] +/gm, '• ').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>').replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]);
}

export const say = (lang, key) => both(TEXT[lang][key]);
const sections = (key) => (lang, sources, { semantic }) => join(!semantic && both(TEXT[lang].noDense), listOf(TEXT[lang][key], sources));
export const failed = sections('failed'); export const limited = sections('limited'); const wait = sections('wait');
/** Первое сообщение: разделы. queued: будет ли готовиться ответ. */
export const found = (lang, sources, { semantic, queued }) => (queued ? wait : failed)(lang, sources, { semantic });
/** reply: итог с непустым текстом, поля как у parseReply. unknown: имена, которых не было в тексте для модели. */
export function answer(lang, reply, sources) {
  const t = TEXT[lang]; const used = sources.filter((s) => reply.cited.includes(s.n));
  const list = reply.status === 'none' ? listOf(t.near, sources) : used.length ? listOf(t.sources, used) : listOf(t.unsourced, sources);
  const doubt = reply.unknown?.length > 0 && { html: `⚠️ ${escape(t.unknown)} ${reply.unknown.map((x) => `<code>${escape(x)}</code>`).join(', ')}`, plain: `⚠️ ${t.unknown} ${reply.unknown.join(', ')}` };
  return join({ html: markup(reply.text, sources), plain: reply.text }, doubt, list);
}
/** Итог вопроса для чата. ans: запись ans:<id>. Прежняя версия хранила в ней готовые html и plain. */
export function final({ lang, sources, method }, ans) {
  if (ans.text?.html) return ans.text;
  return ans.status === 'failed' ? (ans.reason === 'limit' ? limited : failed)(lang, sources, { semantic: method !== 'bm25' }) : answer(lang, ans, sources);
}
