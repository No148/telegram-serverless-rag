// Удаляет перечисленные таблицы векторов целиком.
import { db } from 'sdk';
export default async function ({ drop }) { for (const t of drop) { if (!/^x7_(f32|i8)_\d+_(row|blk)$/.test(t)) throw new Error(t); await db.run(`DROP TABLE IF EXISTS ${t}`); } return { drop }; }
