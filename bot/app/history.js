// История и избранное в Telegram CloudStorage. Без DOM.
// hist_<время>_<ID вопроса>: снимок целиком или «#n», если он разрезан на n частей с окончаниями _1…_n.
// Окончание _s: звезда. Время в имени даёт порядок без чтения записей. Предел значения считается в байтах, проверено на стенде.
const VALUE_BYTES = 4096; const MAX_RECORDS = 300; const MAX_KEYS = 1000; // у Telegram 1024, запас для настроек
const NAME = /^(hist_([0-9a-z]+)_[0-9a-f]{32})(?:_(\d+|s))?$/;
const STALE_MS = 2 * 86400000; // к этому времени недописанный снимок уже никто не закончит

const bytes = (text) => new TextEncoder().encode(text).length;
/** Режет текст на части не длиннее size байт, не разрывая символы. */
export function split(text, size) {
  const parts = []; let part = ''; let used = 0;
  for (const ch of text) { const n = bytes(ch); if (used + n > size) { parts.push(part); part = ''; used = 0; } part += ch; used += n; }
  return [...parts, part];
}
export const nameOf = ({ at, id }) => `hist_${at.toString(36)}_${id}`;
const fail = (code) => Object.assign(new Error(code), { code });

/** cloud(метод, ...аргументы, callback): вызов CloudStorage. */
export function createHistory({ cloud, now = Date.now, timeout = 15000 }) {
  const late = new Set(); const doomed = new Set(); // записи без ответа и те из них, что успели удалить
  /** Тайм-аут не означает отказ: клиент Telegram может выполнить запись позже. Если её уже удалили, удаляем ещё раз. */
  const op = (method, ...args) => new Promise((resolve, reject) => {
    const key = method === 'setItem' ? args[0] : null; let over = false;
    const timer = setTimeout(() => { over = true; if (key) late.add(key); reject(fail('TIMEOUT')); }, timeout);
    const done = (error, value) => {
      if (over) { if (key) { late.delete(key); if (doomed.delete(key) && !error) op('removeItems', [key]).catch(() => {}); } return; }
      over = true; clearTimeout(timer); if (error) reject(fail(String(error))); else resolve(value);
    };
    try { cloud(method, ...args, done); } catch (e) { done(e.message || 'UNSUPPORTED'); }
  });
  // Операции идут по одной: частые параллельные записи Telegram задерживает, а удаление не должно обгонять сохранение
  let tail = Promise.resolve();
  const inTurn = (work) => { const r = tail.then(work); tail = r.catch(() => {}); return r; };

  async function put(key, value) {
    doomed.delete(key);
    try { await op('setItem', key, value); } catch (e) { if (e.code !== 'TIMEOUT' || (await op('getItem', key)) !== value) throw e; }
  }
  async function drop(keys) {
    for (const k of keys) if (late.has(k)) doomed.add(k);
    for (let i = 0; i < keys.length; i += 100) await op('removeItems', keys.slice(i, i + 100));
  }
  const keys = async () => (await op('getKeys')).filter((k) => NAME.test(k));
  const ownedBy = (name) => (k) => k === name || k.startsWith(`${name}_`);

  return {
    /** Сохраняет снимок один раз. Повтор с тем же вопросом ничего не меняет. Бросает ошибку с code, FULL: место закончилось. */
    save: (record) => inTurn(async () => {
      const name = nameOf(record); const have = await keys(); if (have.includes(name)) return name;
      const text = JSON.stringify(record); const parts = bytes(text) <= VALUE_BYTES ? [] : split(text, VALUE_BYTES);
      if (have.filter((k) => !NAME.exec(k)[3]).length >= MAX_RECORDS || have.length + parts.length + 1 > MAX_KEYS) throw fail('FULL');
      for (const [i, part] of parts.entries()) await put(`${name}_${i + 1}`, part);
      await put(name, parts.length ? `#${parts.length}` : text); // указатель последним: недописанный снимок не виден
      return name;
    }),
    /** Имена снимков от новых к старым: [{ name, star }]. */
    list: () => inTurn(async () => {
      const all = await keys(); const set = new Set(all); const main = all.filter((k) => !NAME.exec(k)[3]);
      const orphans = all.filter((k) => { const [, name, at] = NAME.exec(k); return !set.has(name) && now() - parseInt(at, 36) > STALE_MS; });
      if (orphans.length) await drop(orphans).catch(() => {});
      return main.sort().reverse().map((name) => ({ name, star: set.has(`${name}_s`) }));
    }),
    /** Снимки в порядке names. null: запись удалена или повреждена. */
    read: (names) => inTurn(async () => {
      if (!names.length) return [];
      const main = await op('getItems', names); const cut = names.flatMap((n) => { const m = /^#(\d+)$/.exec(main[n] ?? ''); return m ? Array.from({ length: Number(m[1]) }, (_, i) => `${n}_${i + 1}`) : []; });
      const parts = cut.length ? await op('getItems', cut) : {};
      return names.map((n) => {
        const own = cut.filter((k) => k.startsWith(`${n}_`)); if (own.some((k) => !parts[k])) return null;
        try { return JSON.parse(own.length ? own.map((k) => parts[k]).join('') : main[n]); } catch { return null; }
      });
    }),
    star: (name, on) => inTurn(() => (on ? put(`${name}_s`, '1') : drop([`${name}_s`]))),
    remove: (name) => inTurn(async () => {
      const own = ownedBy(name); for (const k of late) if (own(k)) doomed.add(k);
      await drop((await keys()).filter(own)); if ((await keys()).some(own)) throw fail('PARTIAL');
    }),
    /** Удаляет все снимки, части и звёзды. Настройки не трогает. PARTIAL: удалилось не всё, нужен повтор. */
    clear: () => inTurn(async () => {
      for (const k of late) if (NAME.test(k)) doomed.add(k);
      await drop(await keys()); if ((await keys()).length) throw fail('PARTIAL');
    }),
    /** Настройки: { lang, history }. Пустая строка означает, что ключа нет. */
    settings: () => inTurn(async () => { const r = await op('getItems', ['set_lang', 'set_history']); return { lang: r.set_lang || null, history: r.set_history || null }; }),
    set: (key, value) => inTurn(() => put(`set_${key}`, value)),
  };
}
