# Telegram Dev Assistant

A Telegram bot that answers developers' questions about the Bot API, in Russian or English, with links to the sections of the official docs it used.

**The bot works, but only its owner can use it for now.** The latest search, per-user quota and explanation screen were deployed on December 28, 2026 and passed all 30 automated checks on the platform.

## How often did the bot get the answer right?

**[Read the final article](articles/telegram-serverless-search-to-answer/README.md)** about hybrid search, missing evidence, model errors, and the practical limits of Telegram Serverless.

On 54 answerable questions, vector search found a relevant section in the top five 46 times and hybrid search 45. Requiring coverage of every fact reversed the order, 43 to 44. The new code therefore uses hybrid search, falling back to BM25 when the question vector is unavailable.

On 43 questions the prompt contained all the required evidence. **26/54 passed twice under the original rule.** A later review would credit eight more for answering the practical question, giving about **34/54**. That changes how many questions fell short despite complete evidence from 17 to nine, compared with 11 missing evidence. The comparison depends on grading. Only hybrid answers were generated. Five of six separate refusal cases passed twice. We haven't measured user task completion.

[Check the saved results](experiments/iteration-6/README.md) with `node experiments/iteration-6/audit.mjs`. No API keys required.

## Can the search run inside Telegram?

The plan was hybrid search, which looks for matching words and for similar meaning, then merges the two lists. [Telegram Serverless](https://core.telegram.org/bots/serverless) runs bot code next to a SQLite database. The first question was whether that is fast enough to do without a separate vector database.

The benchmark searched 2,000 synthetic chunks, about twice what the real docs should come to. This is the time inside the function that runs the search, at the 95th percentile:

| Workload | Searches | Endpoint p95 |
|---|---:|---:|
| One at a time | 300 | 71 ms |
| 60 batches of five | 300 | 118 ms |

Both are well within the 500 ms budget, so the bot searches inside Telegram. Turning a question into a vector takes a call to an outside model, and that time isn't included here. In later runs on the real docs that call took between 457 and 590 ms at the 95th percentile, and hybrid search itself up to 67 ms.

- **[Read the article](articles/hybrid-search-on-telegram-serverless/README.md)** for where the time goes, what happens at 20,000 chunks and how to replace the index while serving queries.
- **[Recompute the numbers](experiments/iteration-0/README.md)** from the saved data. You need Git and Node.js, but no Telegram account or keys.

## How did search perform during development?

Each of 18 development questions, half in Russian and half in English, was searched in the real docs. This is how often a right section came up in the first five:

| Method | All, of 18 | Russian, of 9 | English, of 9 |
|---|---:|---:|---:|
| Matching words (BM25) | 11 | 3 | 8 |
| Similar meaning, bge-m3 | 15 | 6 | 9 |
| Similar meaning, qwen3-embedding-0.6b | 16 | 7 | 9 |
| Hybrid, matching words and bge-m3 merged | 15 | 6 | 9 |

The docs are in English, so matching words can't help with a Russian question that has no method names or numbers in it. The bot uses bge-m3. The rule, set before the run, was to switch only if another model found at least two more. With 18 questions, a gap of one or two says little about which model is better.

Merging the lists found the same 15 questions as bge-m3 alone. But two of those answers need a second section as well, and merging pushed it out of the first five. That led to the initial vector-only choice. The separate 60-question evaluation above changed it.

- **[Read the article](articles/does-hybrid-search-beat-vector-search/README.md)** for how merging works, what it lost and how to check whether it could help you.
- **Every ranked list, the misses and the commands** are in the reports on the [separate methods](experiments/iteration-2/README.md) and on [merging](experiments/iteration-3/README.md), in Russian.

## What's in the repository

| Folder | Contents |
|---|---|
| [`articles/`](articles/) | Three articles, in English |
| [`bot/`](bot/README.md) | The bot: code, tests and setup. The README is in Russian |
| [`experiments/iteration-0/`](experiments/iteration-0/README.md) | Benchmark code, raw results and report scripts |
| [`experiments/iteration-1/`](experiments/iteration-1/README.md) | Scripts that build the search corpus from the Bot API docs and Bots FAQ, and 20 development questions. The README is in Russian |
| [`experiments/iteration-2/`](experiments/iteration-2/README.md) | Search quality on the development questions: ranked lists, metrics, checks. The README is in Russian |
| [`experiments/iteration-3/`](experiments/iteration-3/README.md) | Merging the two lists: results, an independent check and timing. The README is in Russian |
| [`experiments/iteration-4/`](experiments/iteration-4/README.md) | Choosing the answer model: rules, graded answers and results on 26 questions. The README is in Russian |
| [`experiments/iteration-6/`](experiments/iteration-6/README.md) | Held-out evaluation, query types, grading and offline checks |
| [`docs/`](docs/) | Design docs and the full report, in Russian |

The Russian docs cover the [bot's design](docs/overview.md), [search and how it will be evaluated](docs/search.md), the [platform](docs/platform.md), the [benchmark method](docs/benchmark.md) and the [full results](docs/benchmark-results.md).

## What's next

The [release checklist](docs/release.md) separates local verification from deployment and public access. The current corpus covers the Bot API and FAQ. Adding the Serverless manual requires a new evaluation.

## License

Code is under [MIT](LICENSE), text and data under [CC BY 4.0](LICENSE-CC-BY-4.0.txt). [LICENSING.md](LICENSING.md) lists the exceptions.
