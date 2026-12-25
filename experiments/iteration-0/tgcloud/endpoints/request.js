// Показывает сохранённый запрос его автору.
import { readRequest, requireUser } from '../lib/requests.js';

export default async function ({ id }, ctx) {
  return readRequest(id, requireUser(ctx));
}
