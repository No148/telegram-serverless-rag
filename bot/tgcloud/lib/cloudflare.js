// Вызовы Cloudflare Workers AI: вектор вопроса и ответ модели.
import { fetch } from 'sdk';
import { ceiling, spend } from './budget.js';
import { CLOUDFLARE_ACCOUNT_ID as account, CLOUDFLARE_API_TOKEN as token } from './secrets.js';
import { llmRequest, messagesFor, parseCompletion } from './llm_request.js';
import { DIM } from './search.js';

const EMBEDDER = '@cf/baai/bge-m3'; // выбрана на итерации 2
const MODEL = 'gemma';              // выбрана на итерации 4

/** Дополняет ошибку статусом и числовыми кодами Cloudflare: в журнал попадают только они, см. brief в store.js. */
function explained(status, body, parse) {
  try { return parse(); } catch (e) {
    let list; try { list = JSON.parse(body)?.errors; } catch { /* не JSON */ }
    throw Object.assign(e, { status, codes: (Array.isArray(list) ? list : []).map((x) => x?.code).filter(Number.isInteger).slice(0, 3) });
  }
}
/** Вектор единичной длины. Близость тогда равна скалярному произведению. */
export function parseVector(status, body) {
  let j; try { j = JSON.parse(body); } catch { throw new Error(`HTTP ${status}, не JSON`); }
  if (status !== 200 || j?.success === false) throw new Error(`HTTP ${status}: ${JSON.stringify(j?.errors ?? null).slice(0, 200)}`);
  const v = j?.result?.data?.[0];
  if (!Array.isArray(v) || v.length !== DIM || !v.every(Number.isFinite)) throw new Error(`вектор вопроса: нужно ${DIM} чисел`);
  let s = 0; for (const x of v) s += x * x;
  if (!s) throw new Error('вектор вопроса нулевой');
  const k = 1 / Math.sqrt(s); return Float32Array.from(v, (x) => x * k);
}
export async function embedQuestion(question) {
  const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${EMBEDDER}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text: [question] }),
  });
  const body = await r.text(); return explained(r.status, body, () => parseVector(r.status, body));
}
/** sources: результат buildContext. lang: язык ответа. Если дневной лимит исчерпан, бросает ошибку с limited. */
export async function generate(question, sources, lang) {
  const messages = messagesFor(question, sources, lang); const { url, options } = llmRequest(MODEL, messages, { account, token });
  return spend(ceiling(MODEL, messages), async () => { const r = await fetch(url, options); const body = await r.text(); return explained(r.status, body, () => parseCompletion(MODEL, r.status, body)); });
}
