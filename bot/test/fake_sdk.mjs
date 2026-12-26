// Подмена модуля sdk: SQLite в памяти, kv и cache в Map, Telegram, очередь и сеть через state. Модули бота работают без изменений.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

export const sqlite = new DatabaseSync(':memory:'); export const kv = new Map();
export const state = { fetch: null, enqueue: null, api: null, kvSet: null, kvAdd: null, kvGet: null, kvIncr: null, skip: 0 };
// skip: на сколько мс прыгают часы при каждом обращении к cache, чтобы не ждать настоящие 20 с
const clock = Date.now; let ahead = 0; Date.now = () => clock() + ahead; export const jump = (ms) => { ahead += ms; };
const copy = (x) => JSON.parse(JSON.stringify(x));
globalThis.fakeSdk = {
  db: {
    async run(sql, p = {}) { sqlite.prepare(sql).run(p); },
    async values(sql, p = {}) { return sqlite.prepare(sql).all(p).map(Object.values); },
  },
  cache: { async get() { ahead += state.skip; await new Promise((r) => setImmediate(r)); return null; } },
  kv: {
    async get(k) { await state.kvGet?.(k); return kv.has(k) ? copy(kv.get(k)) : null; },
    async set(k, v, o) { if (!o?.ttl) throw new Error(`${k}: нужен срок хранения`); if (!/^[\w.:/-]{1,128}$/.test(k)) throw new Error('неверный ключ'); await state.kvSet?.(k); kv.set(k, copy(v)); return true; },
    async add(k, v, o) { if (!o?.ttl) throw new Error(`${k}: нужен срок хранения`); await state.kvAdd?.(k); if (kv.has(k)) return false; kv.set(k, copy(v)); return true; },
    async incr(k, delta = 1, o = {}) {
      if (!Number.isInteger(delta)) throw new TypeError('delta'); if (o.create === false && 'ttl' in o) throw new TypeError('ttl'); await state.kvIncr?.(k, delta);
      if (!kv.has(k)) { if (o.create === false) return null; if (!o.ttl) throw new Error(`${k}: нужен срок хранения`); }
      kv.set(k, (kv.get(k) ?? 0) + delta); return kv.get(k);
    },
    async entries({ prefix }) { return { entries: [...kv].filter(([k]) => k.startsWith(prefix)), cursor: null }; },
  },
  tasks: { enqueue: (...a) => state.enqueue(...a) },
  api: new Proxy({}, { get: (_, method) => (p) => state.api(method, copy(p)) }),
  fetch: async (url, options) => { if (!state.fetch) throw new Error('сеть в локальной проверке закрыта'); return state.fetch(url, options); },
};
globalThis.fakeSecrets = { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'key', OWNER_ID: 7 };
const module = (names, from) => ({ url: `data:text/javascript,${encodeURIComponent(`export const { ${names} } = ${from};`)}`, format: 'module', shortCircuit: true });
registerHooks({ resolve: (name, ctx, next) => (name === 'sdk' ? module('db, cache, kv, tasks, api, fetch', 'globalThis.fakeSdk')
  : name.endsWith('/secrets.js') ? module('CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, OWNER_ID', JSON.stringify(globalThis.fakeSecrets)) : next(name, ctx)) });
