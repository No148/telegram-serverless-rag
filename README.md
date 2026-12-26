# Telegram Dev Assistant

A Telegram bot that will answer developers' questions about the Bot API, in Russian or English, with a link to the right section of the official docs.

**There is no bot to try yet.** So far this repository holds a speed benchmark on synthetic data, a first test of search quality on 18 development questions, and the design docs for the bot.

## Can the search run inside Telegram?

The bot will use hybrid search, which looks for matching words and for similar meaning, then merges the two lists. [Telegram Serverless](https://core.telegram.org/bots/serverless) runs bot code next to a SQLite database. The first question was whether that is fast enough to do without a separate vector database.

The benchmark searched 2,000 synthetic chunks, about twice what the real docs should come to. This is the time inside the function that runs the search, at the 95th percentile:

| Workload | Searches | Endpoint p95 |
|---|---:|---:|
| One at a time | 300 | 71 ms |
| 60 batches of five | 300 | 118 ms |

Both are well within the 500 ms budget, so the first version of the bot will search inside Telegram. Turning a question into a vector takes a call to an outside model, and that time isn't included here. In a later run on the real docs that call took up to 590 ms at the 95th percentile, and the vector search itself 52 ms.

- **[Read the article](articles/hybrid-search-on-telegram-serverless/README.md)** for where the time goes, what happens at 20,000 chunks and how to replace the index while serving queries.
- **[Recompute the numbers](experiments/iteration-0/README.md)** from the saved data. You need Git and Node.js, but no Telegram account or keys.

## Does it find the right section?

Partly tested. Each of 18 development questions, half in Russian and half in English, was searched in the real docs. This is how often a right section came up in the first five:

| Method | All, of 18 | Russian, of 9 | English, of 9 |
|---|---:|---:|---:|
| Matching words (BM25) | 11 | 3 | 8 |
| Similar meaning, bge-m3 | 15 | 6 | 9 |
| Similar meaning, qwen3-embedding-0.6b | 16 | 7 | 9 |

The docs are in English, so matching words can't help with a Russian question that has no method names or numbers in it. The bot will use bge-m3. The rule, set before the run, was to switch only if another model found at least two more. With 18 questions, a gap of one or two says little about which model is better. The merged list hasn't been tested yet, and a separate set of 60 questions is locked until the end.

[Every ranked list, the misses and the commands](experiments/iteration-2/README.md) are in the repository, in Russian.

## What's in the repository

| Folder | Contents |
|---|---|
| [`articles/`](articles/hybrid-search-on-telegram-serverless/README.md) | The article, in English |
| [`experiments/iteration-0/`](experiments/iteration-0/README.md) | Benchmark code, raw results and report scripts |
| [`experiments/iteration-1/`](experiments/iteration-1/README.md) | Scripts that build the search corpus from the Bot API docs and Bots FAQ, and 20 development questions. The README is in Russian |
| [`experiments/iteration-2/`](experiments/iteration-2/README.md) | Search quality on the development questions: ranked lists, metrics, checks. The README is in Russian |
| [`docs/`](docs/) | Design docs and the full report, in Russian |

The Russian docs cover the [planned bot](docs/overview.md), [search and how it will be evaluated](docs/search.md), the [platform](docs/platform.md), the [benchmark method](docs/benchmark.md) and the [full results](docs/benchmark-results.md).

## What's next

The Bot API docs and Bots FAQ are split into 902 chunks, and the real bge-m3 vectors are already on the platform. The next step is to merge the two lists and see whether that beats either one alone. The bot comes after that.

## License

Code is under [MIT](LICENSE), text and data under [CC BY 4.0](LICENSE-CC-BY-4.0.txt). [LICENSING.md](LICENSING.md) lists the exceptions.
