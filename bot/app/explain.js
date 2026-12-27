// Разбор поиска: что изменилось между способами и как посчитан балл. Без DOM, данные приходят от endpoint explain.
export const METHODS = ['dense', 'bm25', 'rrf'];

/** Строки списка name: { s: раздел, place, change }. change: место в списке name относительно поиска, по которому построен ответ.
 *  kind: up, down, same или new (раньше не входил в показанные разделы). was: прежнее место, null: вне первых двадцати. */
export function rows(r, name) {
  const base = r.lists[r.method].length;
  return (r.lists[name] ?? []).map((i, at) => {
    const s = r.sections[i]; const place = at + 1; if (name === r.method) return { s, place, change: null };
    const was = s[r.method]?.place ?? null; return { s, place, change: { kind: was === null || was > base ? 'new' : was > place ? 'up' : was < place ? 'down' : 'same', was } };
  });
}
/** Разделы ответа, которых нет среди показанных в списке name. Пустой список ничего не вытеснил. */
export const dropped = (r, name) => (r.lists[name]?.length ? r.lists[r.method].filter((i) => !r.lists[name].includes(i)).map((i) => r.sections[i]) : []);

export const decimal = (x, digits, lang) => x.toFixed(digits).replace('.', lang === 'ru' ? ',' : '.');
/** 1/(60+1) + 1/(60+2) = 0,0325. Первое слагаемое по смыслу, второе по словам. */
export const formula = (s, k, lang) => `${[s.dense, s.bm25].filter(Boolean).map((x) => `1/(${k}+${x.place})`).join(' + ')} = ${decimal(s.rrf.score, 4, lang)}`;

/** Начало текста одной строкой, без заголовка раздела: он повторяется в каждом фрагменте. */
export function excerpt(text) { const lines = text.split('\n'); return lines.filter((x) => x !== lines[0]).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300); }
