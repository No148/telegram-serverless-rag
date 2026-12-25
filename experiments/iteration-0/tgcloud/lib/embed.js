// Эмбеддинги через Cloudflare Workers AI. У каждой модели свой формат запроса и ответа.
import { fetch } from 'sdk';
import { CLOUDFLARE_ACCOUNT_ID as ACC, CLOUDFLARE_API_TOKEN as KEY } from './secrets.js';

export const MODELS = {
  gemma: { id: '@cf/google/embeddinggemma-2', body: (t) => ({ input: t.map((x) => `task: search result | query: ${x}`) }) },
  qwen: { id: '@cf/qwen/qwen3-embedding-0.6b', body: (t) => ({ text: t }) },
  bge: { id: '@cf/baai/bge-m3', body: (t) => ({ text: t }) },
};
export async function embed(name, texts) {
  const m = MODELS[name];
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${ACC}/ai/run/${m.id}`, {
    method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify(m.body(texts)),
  });
  const text = await r.text(); let j;
  try { j = JSON.parse(text); } catch { throw new Error(`HTTP ${r.status}, не JSON`); }
  if (!r.ok || j.success === false) throw new Error(`HTTP ${r.status}: ${JSON.stringify(j.errors ?? j).slice(0, 200)}`);
  const d = j.result?.data ?? j.data;
  return { vectors: d.map((x) => (Array.isArray(x) ? x : x.embedding)), bytes: text.length, keys: Object.keys(j.result ?? j) };
}
