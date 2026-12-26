// Итерация 2. Запрос к модели эмбеддингов и разбор ответа. Один код для локального прогона и стенда,
// поэтому здесь нет обращений к sdk и секретам: ключ и сеть передаёт вызывающий.
// Форматы: developers.cloudflare.com/workers-ai/models, проверено 26 декабря 2026 года.
export const DIM = 1024;
export const MAX_TEXTS = 32; // предел qwen по схеме, для bge используем тот же
export const EMBEDDERS = {
  bge: { id: '@cf/baai/bge-m3', fields: { query: 'text', document: 'text' }, instruction: null },
  // Инструкцию не отправляем: сервис сам добавляет её к queries. Текст записан, чтобы попасть в манифест
  qwen: { id: '@cf/qwen/qwen3-embedding-0.6b', fields: { query: 'queries', document: 'documents' }, instruction: 'Given a web search query, retrieve relevant passages that answer the query' },
};

/** kind: query для вопроса, document для фрагмента. */
export function embedRequest(model, kind, texts) {
  const m = Object.hasOwn(EMBEDDERS, model) ? EMBEDDERS[model] : null;
  if (!m) throw new Error(`неизвестная модель ${model}`);
  if (!Object.hasOwn(m.fields, kind)) throw new Error(`неизвестный вид текста ${kind}`);
  if (!Array.isArray(texts) || !texts.length || texts.length > MAX_TEXTS || !texts.every((t) => typeof t === 'string' && t.trim())) throw new Error(`нужно от 1 до ${MAX_TEXTS} непустых текстов`);
  return { id: m.id, body: { [m.fields[kind]]: texts } };
}
export function httpRequest(model, kind, texts, { account, token }) {
  const { id, body } = embedRequest(model, kind, texts);
  return {
    url: `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${id}`,
    options: { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  };
}

/** Проверяет ответ целиком: нужное число векторов, размерность, конечные числа, ненулевая длина. */
export function parseVectors(status, text, count) {
  let j; const fail = (message) => { throw Object.assign(new Error(message), { status }); };
  try { j = JSON.parse(text); } catch { fail(`HTTP ${status}, не JSON`); }
  if (status !== 200 || j?.success === false) fail(`HTTP ${status}: ${JSON.stringify(j?.errors ?? null).slice(0, 200)}`);
  const data = j?.result?.data;
  if (!Array.isArray(data) || data.length !== count) fail(`векторов ${data?.length ?? 'нет'}, нужно ${count}`);
  data.forEach((v, i) => {
    if (!Array.isArray(v) || v.length !== DIM) fail(`вектор ${i}: размерность ${v?.length ?? 'неизвестна'}, нужно ${DIM}`);
    if (!v.every(Number.isFinite)) fail(`вектор ${i}: есть нечисловые значения`);
    if (!v.some((x) => x !== 0)) fail(`вектор ${i} нулевой`);
  });
  return data;
}
/** Единичная длина, float32. Близость тогда равна скалярному произведению. */
export function normalize(v) {
  let s = 0; for (const x of v) s += x * x;
  const k = 1 / Math.sqrt(s); if (!Number.isFinite(k)) throw new Error('вектор нельзя нормировать');
  return Float32Array.from(v, (x) => x * k);
}
