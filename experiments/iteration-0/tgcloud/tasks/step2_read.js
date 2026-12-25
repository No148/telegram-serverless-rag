// Шаг 2. Читает из kv то, что записали развёрнутые задачи.
import { kv } from 'sdk';

export default async function ({ prefix }) {
  const { entries } = await kv.entries({ prefix, limit: 100 });
  return { entries };
}
