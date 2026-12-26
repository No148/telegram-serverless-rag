// Итерация 1. Подготовка реального корпуса. Запускается через scripts/real_import.mjs, который не пишет тексты в журнал.
import * as real from '../lib/real.js';

export default async function ({ action, ver, step = 0, ...rest }) {
  switch (action) {
    case 'begin': return real.begin({ ver, ...rest });
    case 'part': return real.part({ ver, ...rest });
    case 'check': return real.check(ver);
    case 'verify': return real.verify({ ver, ...rest });
    case 'text': return real.indexText(ver);
    case 'vectors': return real.indexVectors(ver, step);
    case 'vpart': return real.vectorPart({ ver, ...rest });
    case 'vstate': return real.vectorState(ver);
    case 'vblock': return real.vectorBlock(ver, step);
    case 'questions': return real.questions({ ver, ...rest });
    case 'questionsSha': return real.questionsSha(ver);
    case 'ready': return real.ready(ver, rest.vectors);
    case 'versions': await real.setup(); return real.versions();
    default: throw new Error(`неизвестное действие ${action}`);
  }
}
