// Корпус, вопросы и их хеши. Любой другой файл вопросов отклоняется. Контрольная выборка открывается только с HOLDOUT=open, итерация 6.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CORPUS = 'f3036df2bc514286972fc1ff21291ba0eaf8834c9306663bf56d8e8c9420d3cc';
export const BUILD = path.join(HERE, '../iteration-1/local/builds', CORPUS);
/** Разметка с вопросами. */
export const LABELS = {
  '82b6456e8ad4e7061aa7de46e9711ce7b6100dc266efa1fe32926f56545d8658': 'dev',
  '0b98f3f604cb3ea51ac6b646698c2b47857974e0a399410d3e9b2eb8a88527ec': 'dev-refusals', // итерация 4, шесть вопросов без ответа
  '84f347aad6146007936a1de20c2cb9e61300c12cf7d78567d93ff56fa537ff67': 'holdout', // хеш из receipt.json, записан при заморозке 26 декабря 2026 года
};
/** Переводы: только id и текст вопроса, разметку берём из файла выше. */
export const TRANSLATIONS = {
  '4b0739281ceaa1b1c7e3873bdbe88b6d50948fe45d94cb8bd551f81fcc8036db': 'dev-en',
};
export const sha = (x) => createHash('sha256').update(x).digest('hex');
const jsonl = (bytes) => bytes.toString('utf8').trimEnd().split('\n').map((l) => JSON.parse(l));

/** Останавливается до чтения, если путь ведёт в local/holdout, в том числе через ссылку или короткое имя. */
export function guard(file) {
  if (process.env.HOLDOUT === 'open') return file;
  const forms = [path.resolve(file)];
  try { forms.push(fs.realpathSync.native(file)); } catch { /* файла нет, об этом скажет чтение */ }
  if (forms.some((p) => /[\\/]local[\\/]+holdout([\\/]|$)/i.test(p))) throw new Error('контрольная выборка закрыта до итерации 6');
  return file;
}
function readKnown(file, known) {
  if (!file) throw new Error('нужен явный путь к файлу вопросов');
  const bytes = fs.readFileSync(guard(file)); const hash = sha(bytes);
  if (!Object.hasOwn(known, hash)) throw new Error(`неизвестный файл вопросов, SHA-256 ${hash}`);
  return { name: known[hash], sha: hash, rows: jsonl(bytes) };
}
/** labels: файл с разметкой. translation: необязательный перевод, оставляет только переведённые вопросы. */
export function loadQuestions(labels, translation) {
  const base = readKnown(labels, LABELS);
  if (!translation) return { name: base.name, labelsSha: base.sha, questions: base.rows };
  const other = readKnown(translation, TRANSLATIONS); const byId = new Map(base.rows.map((q) => [q.id, q]));
  const questions = other.rows.map(({ id, question }) => ({ ...(byId.get(id) ?? (() => { throw new Error(`перевод неизвестного вопроса ${id}`); })()), question }));
  return { name: `${base.name}+${other.name}`, labelsSha: base.sha, translationSha: other.sha, questions };
}
export function loadChunks(dir = BUILD) {
  const raw = fs.readFileSync(path.join(dir, 'manifest.json'));
  if (sha(raw) !== path.basename(dir)) throw new Error('манифест не соответствует идентификатору сборки');
  const data = fs.readFileSync(path.join(dir, 'chunks.jsonl'));
  if (sha(data) !== JSON.parse(raw).chunks_sha256) throw new Error('chunks.jsonl не соответствует манифесту');
  return jsonl(data);
}
/** Разбирает «--имя значение» и отдельные слова. */
export function args(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[++i]; else out._.push(argv[i]);
  return out;
}
export const isMain = (url) => process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(url);
