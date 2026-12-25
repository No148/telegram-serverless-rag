// Создаёт запрос владельца, уже истёкший запрос владельца и запрос постороннего.
import { kv } from 'sdk';
import { createRequest } from '../lib/requests.js';
import { lexical } from '../lib/lexical.js';

export default async function () {
  const owner = await kv.get('owner'); const question = 'Что делать с retry_after?'; const found = lexical(question);
  return {
    own: await createRequest({ userId: owner, question, found }),
    expired: await createRequest({ userId: owner, question, found, visibleMs: -1 }),
    foreign: await createRequest({ userId: 1, question: 'Секретный вопрос постороннего', found }),
  };
}
