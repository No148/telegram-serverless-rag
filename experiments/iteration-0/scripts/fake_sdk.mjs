// Подмена модуля sdk для локальных проверок: SQLite в памяти, kv и cache в Map, сеть через state.fetch.
// Импортируется раньше модулей стенда. Сами модули tgcloud работают без изменений.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

export const sqlite = new DatabaseSync(':memory:');
export const kv = new Map();
export const state = {
  failOn: null, // обрыв связи перед запросом, который содержит эту строку
  fetch: null, // без подмены любое обращение к сети завершается ошибкой
};
globalThis.fakeSdk = {
  db: {
    async run(sql, p = {}) { if (state.failOn && sql.includes(state.failOn)) { state.failOn = null; throw new Error('обрыв'); } sqlite.prepare(sql).run(p); },
    // Числовое имя столбца встало бы впереди id
    async values(sql, p = {}) { return sqlite.prepare(sql.replace('id, 0, v', 'id, 0 AS norm, v')).all(p).map(Object.values); },
  },
  cache: { async get() { return null; } },
  kv: { async get(k) { return kv.get(k) ?? null; } },
  async fetch(url, options) { if (!state.fetch) throw new Error('сеть в локальной проверке закрыта'); return state.fetch(url, options); },
  EndpointError: class extends Error { constructor(m, p) { super(m); this.parameters = p; } },
};
const url = 'data:text/javascript,export const { db, cache, kv, fetch, EndpointError } = globalThis.fakeSdk;';
registerHooks({ resolve: (name, ctx, next) => (name === 'sdk' ? { url, format: 'module', shortCircuit: true } : next(name, ctx)) });
