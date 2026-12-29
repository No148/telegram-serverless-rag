// Подмена модуля sdk: SQLite в памяти, kv и cache в Map, Telegram, очередь и сеть через state. Модули бота работают без изменений.
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';

export const sqlite = new DatabaseSync(':memory:'); export const kv = new Map();
export const state = { fetch: null, enqueue: null, api: null, kvSet: null, kvAdd: null, kvGet: null, kvIncr: null, kvSwap: null, cacheGet: null, reads: null, hide: null, stale: null, skip: 0 };
// hide(ключ, настройки): true, если запись ещё не видна. stale(ключ, настройки): прежнее значение, если чтение отстало. reads: сюда пишем, какие чтения getMany были согласованными
export const ttls = new Map(); // срок последней записи ключа в секундах
// skip: на сколько мс прыгают часы при каждом обращении к cache, чтобы не ждать настоящие 20 с
const clock = Date.now; let ahead = 0; Date.now = () => clock() + ahead; export const jump = (ms) => { ahead += ms; };
const copy = (x) => JSON.parse(JSON.stringify(x));
globalThis.fakeSdk = {
  db: {
    async run(sql, p = {}) { sqlite.prepare(sql).run(p); },
    async values(sql, p = {}) { return sqlite.prepare(sql).all(p).map(Object.values); },
  },
  cache: { async get(k) { await state.cacheGet?.(k); ahead += state.skip; await new Promise((r) => setImmediate(r)); return null; } },
  kv: {
    async get(k, o) { await state.kvGet?.(k, o); const old = state.stale?.(k, o); if (old) return copy(old); return !state.hide?.(k, o) && kv.has(k) ? copy(kv.get(k)) : null; },
    async getMany(keys, o) { state.reads?.push(Boolean(o?.consistent)); return Promise.all(keys.map((k) => globalThis.fakeSdk.kv.get(k, o))); },
    async compareAndSwap(k, expected, v, o) { await state.kvSwap?.(k); const old = kv.has(k) ? copy(kv.get(k)) : null; if (JSON.stringify(old) !== JSON.stringify(expected)) return { ok: false, value: old }; if (k !== 'access' && !o?.ttl) throw new Error(`${k}: нужен срок хранения`); kv.set(k, copy(v)); if (o?.ttl) ttls.set(k, o.ttl); return { ok: true, value: v }; },
    async set(k, v, o) { if (!o?.ttl) throw new Error(`${k}: нужен срок хранения`); if (!/^[\w.:/-]{1,128}$/.test(k)) throw new Error('неверный ключ'); await state.kvSet?.(k); kv.set(k, copy(v)); ttls.set(k, o.ttl); return true; },
    async add(k, v, o) { if (!o?.ttl) throw new Error(`${k}: нужен срок хранения`); await state.kvAdd?.(k); if (kv.has(k)) return false; kv.set(k, copy(v)); ttls.set(k, o.ttl); return true; },
    async incr(k, delta = 1, o = {}) {
      if (!Number.isInteger(delta)) throw new TypeError('delta'); if (o.create === false && 'ttl' in o) throw new TypeError('ttl'); await state.kvIncr?.(k, delta);
      if (!kv.has(k)) { if (o.create === false) return null; if (!o.ttl) throw new Error(`${k}: нужен срок хранения`); ttls.set(k, o.ttl); }
      kv.set(k, (kv.get(k) ?? 0) + delta); return kv.get(k);
    },
    async entries({ prefix }) { return { entries: [...kv].filter(([k]) => k.startsWith(prefix)), cursor: null }; },
  },
  tasks: { enqueue: (...a) => state.enqueue(...a) },
  api: new Proxy({}, { get: (_, method) => (p) => state.api(method, copy(p)) }),
  fetch: async (url, options) => { if (!state.fetch) throw new Error('сеть в локальной проверке закрыта'); return state.fetch(url, options); },
};
globalThis.fakeSecrets = { CLOUDFLARE_ACCOUNT_ID: 'acc', CLOUDFLARE_API_TOKEN: 'key', OWNER_ID: 7, SITE_URL: 'https://app1.example.com' };
const module = (names, from) => ({ url: `data:text/javascript,${encodeURIComponent(`export const { ${names} } = ${from};`)}`, format: 'module', shortCircuit: true });
registerHooks({ resolve: (name, ctx, next) => (name === 'sdk' ? module('db, cache, kv, tasks, api, fetch', 'globalThis.fakeSdk')
  : name.endsWith('/secrets.js') ? module(Object.keys(globalThis.fakeSecrets).join(', '), JSON.stringify(globalThis.fakeSecrets))
  // CLI запускает проверку как tasks/check внутри tgcloud.
  : ctx.parentURL?.endsWith('/scripts/check_cloud.js') && name.startsWith('../') ? next('../tgcloud/' + name.slice(3), ctx)
  // ?closed: отдельная копия модулей, которая заново читает секреты
  : next(name.startsWith('.') && ctx.parentURL?.endsWith('?closed') ? `${name}?closed` : name, ctx)) });
