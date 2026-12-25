// Шаг 4. Доступны ли сервисы эмбеддингов с платформы. Без ключа и без текста:
// ответ 400/401/403 от самого сервиса означает, что соединение есть.
import { fetch, cache } from 'sdk';

const now = async () => { await cache.get('tick'); return Date.now(); };
const targets = {
  cloudflare: ['GET', 'https://api.cloudflare.com/client/v4/user/tokens/verify'],
  gemini: ['GET', 'https://generativelanguage.googleapis.com/v1beta/models'],
  voyage: ['POST', 'https://api.voyageai.com/v1/embeddings'],
  jina: ['POST', 'https://api.jina.ai/v1/embeddings'],
};

export default async function ({ only }) {
  const out = {};
  for (const [name, [method, url]] of Object.entries(targets)) {
    if (only && only !== name) continue;
    const t = await now();
    try {
      const r = await fetch(url, method === 'POST' ? { method, headers: { 'Content-Type': 'application/json' }, body: '{}' } : { method });
      out[name] = { status: r.status, body: (await r.text()).slice(0, 160) };
    } catch (e) { out[name] = { error: `${e?.name}: ${e?.message}` }; }
    out[name].ms = (await now()) - t;
  }
  return out;
}
