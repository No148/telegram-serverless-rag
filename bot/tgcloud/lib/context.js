// Итерация 4. Какие тексты получает модель. Чистые функции, одни для бота и локального прогона.
// Правила из experiments/iteration-4/README.md, порог позже поднят. Прежняя версия для экспериментов лежит в experiments/iteration-4/frozen/context.mjs.
export const SECTIONS = 5;       // разделов из списка поиска
export const WHOLE_LIMIT = 6000; // раздел не длиннее отдаём целиком, иначе только лучший фрагмент. До 28 декабря 2026 года было 3600: sendPhoto из 3605 знаков терял параметр photo

/** Длина в кодовых точках, как при сборке корпуса: эмодзи считается одним знаком. */
export const size = (text) => [...text].length;

/** Ключ раздела это источник и якорь: api:sendmessage. У вступления якоря нет. */
export function sectionUrl(section) {
  const at = section.indexOf(':'); const source = section.slice(0, at); const anchor = section.slice(at + 1);
  if (!['api', 'faq'].includes(source) || !/^[\w-]+$/.test(anchor)) throw new Error(`неизвестный раздел ${section}`);
  return `https://core.telegram.org/bots/${source}${anchor === 'intro' ? '' : `#${anchor}`}`;
}

/** list: [[раздел, балл, номер лучшего фрагмента], …] по убыванию.
 *  chunksOf(раздел) возвращает все его фрагменты по порядку: [[номер, текст], …].
 *  Возвращает до пяти источников с номерами с единицы. path это заголовки раздела, первая строка любого фрагмента. */
export function buildContext(list, chunksOf) {
  return list.slice(0, SECTIONS).map(([section, , best], i) => {
    const all = chunksOf(section); const own = all.find(([num]) => num === best);
    if (!own) throw new Error(`в разделе ${section} нет фрагмента ${best}`);
    const whole = all.reduce((s, [, text]) => s + size(text), 0) <= WHOLE_LIMIT;
    const used = whole ? all : [own]; const path = own[1].split('\n', 1)[0];
    return { n: i + 1, section, url: sectionUrl(section), path, title: path.split(' > ').at(-1), whole, chunks: used.map(([num]) => num), text: used.map(([, text]) => text).join('\n') };
  });
}
