// Итерация 1. Показывает версии реального корпуса и по просьбе владельца переключает активную.
import { EndpointError } from 'sdk';
import { activate, versions } from '../lib/real.js';
import { requireOwner } from '../lib/requests.js';

export default async function ({ activate: ver }, ctx) {
  await requireOwner(ctx);
  if (ver !== undefined) try { await activate(Number(ver)); } catch (e) { throw new EndpointError(e.message, { code: 'NOT_READY' }); }
  return versions();
}
