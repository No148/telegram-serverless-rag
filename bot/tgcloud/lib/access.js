// Кому отвечает ассистент. Одно правило для чата и Mini App: пока только владельцу.
import { OWNER_ID } from './secrets.js';

const owner = Number(OWNER_ID);
export const configured = Number.isSafeInteger(owner) && owner > 0;
/** user: числовой ID, который подтвердил Telegram. */
export const allowed = (user) => configured && user === owner;
