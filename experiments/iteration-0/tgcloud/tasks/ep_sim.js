// Вызывает настоящий endpoint через run от имени владельца, постороннего или без пользователя.
// Идентификатор владельца берётся из kv и наружу не выходит.
import { kv } from 'sdk';
import request from '../endpoints/request.js';
import control from '../endpoints/control.js';
import search from '../endpoints/search.js';
import saveSeries from '../endpoints/saveSeries.js';
import realSearch from '../endpoints/realSearch.js';
import realVersions from '../endpoints/realVersions.js';

const all = { request, control, search, saveSeries, realSearch, realVersions };
export default async function ({ endpoint, input = {}, as = 'owner' }) {
  const id = as === 'owner' ? await kv.get('owner') : as === 'stranger' ? 1 : null;
  try { return { ok: true, result: await all[endpoint](input, { initData: id ? { user: { id } } : {} }) }; }
  catch (e) { return { ok: false, name: e.name, description: e.message, code: e.parameters?.code }; }
}
