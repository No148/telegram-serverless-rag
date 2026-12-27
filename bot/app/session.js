// Отправка вопроса, ожидание ответа и восстановление после закрытия. Без DOM: сеть, часы и пауза приходят снаружи.
// Пока открыт вопрос, читаем по одному вызову за раз. Вопрос заново никогда не отправляем без действия пользователя.
export const DAY = 86400000;

/** Пауза перед следующим чтением. age: сколько прошло с отправки. null: минута вышла, дальше только по кнопке. */
export const pauseAt = (age) => (age < 5000 ? 1000 : age < 15000 ? 2000 : age < 60000 ? 5000 : null);
const settled = (r) => r && r.state !== 'waiting' && r.state !== 'unknown';

/** p: { key, at, id? }. remember(p) вызываем, когда сервер назвал ID.
 *  К состояниям сервиса добавляются late (нет ответа больше минуты), missing (вопрос не найден) и unsent (не дошёл до сервера). */
export function createSession({ call, now, wait, remember = () => {} }) {
  const take = (p, r) => { if (r.id && !p.id) { p.id = r.id; remember(p); } return r; };
  const read = async (p) => take(p, await (p.id ? call('result', { id: p.id }) : call('find', { key: p.key })));
  const hold = (e) => (Number(e?.parameters?.retry_after) || 0) * 1000; // сервер попросил подождать

  /** Читает, пока не появится итог или не выйдет минута. */
  async function follow(p, show = () => {}) {
    let pause = pauseAt(now() - p.at) ?? 0;
    for (;;) {
      await wait(pause);
      let r = null; let extra = 0;
      try { r = await read(p); } catch (e) { extra = hold(e); }
      if (settled(r)) return r;
      if (r?.state === 'waiting') show(r);
      const next = pauseAt(now() - p.at);
      if (next === null) return r?.state === 'unknown' ? { state: 'missing' } : { ...r, state: 'late' };
      pause = Math.max(next, extra);
    }
  }
  /** Ответ на отправку потерялся. Ищем вопрос по ключу: он мог дойти. */
  async function recover(p, error) {
    let extra = hold(error);
    for (const pause of [1000, 2000, 4000]) {
      await wait(Math.max(pause, extra)); extra = 0;
      try { const r = await read(p); if (r.state !== 'unknown') return r; } catch (e) { extra = hold(e); }
    }
    return { state: 'unsent' };
  }
  /** Повтор с тем же p безопасен: сервер вернёт прежний вопрос и модель второй раз не вызовет. */
  async function send(p, { text, ui }, show = () => {}) {
    let r;
    try { r = take(p, await call('ask', { key: p.key, text, ui })); } catch (e) { r = await recover(p, e); }
    if (settled(r)) return r;
    if (r.state === 'waiting') show(r);
    return follow(p, show);
  }
  /** Одно чтение по кнопке «Проверить ответ». */
  async function check(p) {
    try { const r = await read(p); return settled(r) ? r : r.state === 'unknown' ? { state: 'missing' } : { ...r, state: 'late' }; } catch { return { state: 'late' }; }
  }
  return { send, follow, check };
}

/** Незаконченные вопросы на этом устройстве: ключ, время, ID и отметка done. Текста вопроса и ответа здесь нет.
 *  done: ответ уже показан, но ещё не сохранён в историю. Очистка истории такие записи отменяет.
 *  Имя записи содержит ID пользователя, потому что localStorage у аккаунтов одного устройства может быть общим. */
export function createPending({ storage, user, now }) {
  const name = `pending_${user}`;
  const all = () => { try { const list = JSON.parse(storage.getItem(name) ?? '[]'); return Array.isArray(list) ? list.filter((p) => typeof p?.key === 'string' && Number.isFinite(p.at)) : []; } catch { return []; } };
  const write = (list) => { try { if (list.length) storage.setItem(name, JSON.stringify(list.slice(-5))); else storage.removeItem(name); return true; } catch { return false; } };
  return {
    /** Возвращает действующие записи, просроченные удаляет. */
    list() { const found = all(); const live = found.filter((p) => now() - p.at < DAY && p.at <= now() + DAY); if (live.length !== found.length) write(live); return { live, expired: found.length - live.length }; },
    /** false: запись не удалась, после закрытия ответ не восстановится. */
    put({ key, at, id, done }) { return write([...all().filter((p) => p.key !== key), { key, at, ...(id && { id }), ...(done && { done: true }) }]); },
    has(key) { return all().some((p) => p.key === key); },
    /** Убирает записи, для которых match вернул true. */
    dropAll(match) { return write(all().filter((p) => !match(p))); },
    drop(key) { return write(all().filter((p) => p.key !== key)); },
  };
}
