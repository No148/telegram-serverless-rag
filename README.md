# Telegram Dev Assistant

A Telegram bot that will answer developers' questions about the Bot API, in Russian or English, with a link to the right section of the official docs.

**There is no bot to try yet.** So far this repository holds a benchmark with its code and raw results, and the design docs for the bot. The benchmark measured speed on synthetic data. Whether the search finds the right section hasn't been tested.

## Can the search run inside Telegram?

The bot will use hybrid search, which looks for matching words and for similar meaning, then merges the two lists. [Telegram Serverless](https://core.telegram.org/bots/serverless) runs bot code next to a SQLite database. The first question was whether that is fast enough to do without a separate vector database.

The benchmark searched 2,000 synthetic chunks, about twice what the real docs should come to. This is the time inside the function that runs the search, at the 95th percentile:

| Workload | Searches | Endpoint p95 |
|---|---:|---:|
| One at a time | 300 | 71 ms |
| 60 batches of five | 300 | 118 ms |

Both are well within the 500 ms budget, so the first version of the bot will search inside Telegram. Turning a question into a vector will take a call to an outside model, and that time isn't included here.

- **[Read the article](articles/hybrid-search-on-telegram-serverless/README.md)** for where the time goes, what happens at 20,000 chunks and how to replace the index while serving queries.
- **[Recompute the numbers](experiments/iteration-0/README.md)** from the saved data. You need Git and Node.js, but no Telegram account or keys.

## What's in the repository

| Folder | Contents |
|---|---|
| [`articles/`](articles/hybrid-search-on-telegram-serverless/README.md) | The article, in English |
| [`experiments/iteration-0/`](experiments/iteration-0/README.md) | Benchmark code, raw results and report scripts |
| [`experiments/iteration-1/`](experiments/iteration-1/README.md) | Scripts that build the search corpus from the Bot API docs and Bots FAQ, and 20 development questions. The README is in Russian |
| [`docs/`](docs/) | Design docs and the full report, in Russian |

The Russian docs cover the [planned bot](docs/overview.md), [search and how it will be evaluated](docs/search.md), the [platform](docs/platform.md), the [benchmark method](docs/benchmark.md) and the [full results](docs/benchmark-results.md).

## What's next

The Bot API docs and Bots FAQ are now split into 902 chunks, and search over them stays within the same speed limit. The vectors in that test are still synthetic. The next step is to compare keyword, vector and hybrid search on a prepared set of questions. The bot comes after that.

## License

Code is under [MIT](LICENSE), text and data under [CC BY 4.0](LICENSE-CC-BY-4.0.txt). [LICENSING.md](LICENSING.md) lists the exceptions.
