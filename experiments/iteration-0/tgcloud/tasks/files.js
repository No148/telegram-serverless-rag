// Шаг 5. Отправить файл ботом и прочитать обратно по file_id.
import { api, kv, InputFile } from 'sdk';
import { now } from '../lib/clock.js';

export default async function ({ runId, mb }) {
  const chatId = await kv.get('owner'); const key = `file:${runId}:${mb}`; const r = { mb }; let sent = null;
  try {
    const src = new Uint8Array(mb * 1048576); for (let i = 0; i < src.length; i += 1021) src[i] = i & 255;
    const t0 = await now();
    const m = await api.sendDocument({ chat_id: chatId, document: new InputFile(src, `test-${mb}mb.bin`), disable_notification: true }); sent = m.message_id;
    r.uploadMs = (await now()) - t0; r.downloadMs = [];
    for (let k = 0; k < 3; k++) {
      const t1 = await now(); const got = await api.getFileContent(m.document.file_id); r.downloadMs.push((await now()) - t1);
      r.same = got.length === src.length && [0, 1021, 1021 * 500, 1021 * 1000].every((i) => got[i] === src[i]);
    }
  } catch (e) { r.error = `${e?.name}: ${e?.message}`; }
  if (sent) await api.deleteMessage({ chat_id: chatId, message_id: sent }).catch(() => {});
  await kv.set(key, r, { ttl: 604800 });
}
