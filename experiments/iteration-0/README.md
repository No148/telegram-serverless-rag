# Hybrid search benchmark on Telegram Serverless

Code, raw results and report scripts behind [Benchmarking Hybrid Search on Telegram Serverless](../../articles/hybrid-search-on-telegram-serverless/README.md). You can recompute the numbers from the saved data without a Telegram account, keys or `npm install`.

## Recompute the main table

You need Git and Node.js. The scripts were checked on Node.js 23.5.0.

```sh
git clone https://github.com/No148/telegram-serverless-rag.git
cd telegram-serverless-rag/experiments/iteration-0
node scripts/step7_report.mjs page results/step7-page-raw.jsonl
```

The script prints in Russian. These three rows, shortened here, hold the main table and its control:

```text
Поиск, по одному: 300, ошибок 0, неверных 0 | с ожиданием p50/p95/max 58/76/498 | на платформе 55/71/135 | на странице 290/307/731 | ...
Поиск, по пять: 300, ошибок 0, неверных 0 | с ожиданием p50/p95/max 103/128/144 | на платформе 96/118/137 | на странице 336/362/378 | ...
Пустой запрос, по одному: 300, ошибок 0, неверных 0 | с ожиданием p50/p95/max 3/16/54 | на платформе 3/4/8 | на странице 233/247/284
```

The indented rows under each of them are its three rounds of 100. All times are in milliseconds.

| Output | Meaning |
|---|---|
| `Поиск`, `Пустой запрос` | Search, control endpoint |
| `по одному`, `по пять`, `по десять` | One request at a time, batches of five, batches of ten |
| `Поиск по 1000 фрагментов` | Search over 1,000 chunks, one at a time |
| `ошибок`, `неверных`, `верных` | Errors, failed checks, passed checks |
| `с ожиданием` | Adjusted latency, the number compared with the 500 ms limit |
| `на платформе`, `на странице` | Time inside the endpoint, round trip seen by the Mini App |
| `подготовка`, `bm25`, `чтение`, `близость`, `rrf`, `тексты`, `всего` | Setup, BM25, read vectors, score vectors, merge, fetch texts, all stages |
| `групп с пересечением 60 из 60, все сразу 60` | Batches where some requests overlapped, batches where all of them did |
| `запросов`, `упавших запусков` | Searches, failed runs |
| `первый в запуске, макс` | Slowest first search of a run |
| `способы совпали` | Rows and blocks returned the same top ten |

## Recompute the other numbers

Run these from the same folder. None of them uses the network.

| Numbers in the article | Command | What to look for |
|---|---|---|
| Time per stage, medians, averages | `node scripts/article_chart.mjs` | A table in English. It also redraws `timing-breakdown.svg` |
| 1,000 and 2,000 chunks, rows against blocks | `node scripts/step7_report.mjs sel results/step7-sel.jsonl` | p95 of 41 in `10-f32-1024-blk`, 52 in `1-f32-1024-blk`, 61 in `1-f32-1024-row` |
| int8 at 2,000 chunks | `node scripts/step7_report.mjs sel results/step7-sel.jsonl results/step7-sel-fill.jsonl` | 42 in `1-i8-1024-blk` |
| 5,000 and 10,000 chunks, int8 at 20,000, the incomplete index | `node scripts/step7_report.mjs runs results/step7-scale.jsonl` | 93 in `5-f32-1024-blk`, 147 in `6-f32-1024-blk`, 114 in `7-i8-1024-blk`. In `7-f32-1024-blk`, 234 with 0 of 40 checks passed |
| 20,000 chunks | `node scripts/step7_report.mjs runs results/step7-scale-20000.jsonl` | 295 in `7-f32-1024-blk` |
| Index replacement | `node scripts/step7_swap_report.mjs` | `swap` with 227 reads and 6 switches, `fill` with 95 reads |
| Search replayed on local SQLite | `node scripts/step7_verify_order.mjs` | `10/10 batch hashes matched` for 1,000, 2,000 and 5,000 chunks |

A row name such as `5-f32-1024-blk` means index version 5, float32, 1,024 dimensions, stored in blocks. `row` means one vector per row. Versions 1 and 2 hold 2,000 chunks, 10 holds 1,000, 5 holds 5,000, 6 holds 10,000 and 7 holds 20,000.

- **Which runs count.** The first `sel` command uses background tasks only. One of them failed, and the chain stopped before the last six, so the int8 rows at 2,000 chunks have 90 searches. The second command adds the missing ten from CLI runs, which moves the int8 result from 41 to 42 ms.
- **20,000 chunks.** Use only `step7-scale-20000.jsonl` for float32. The row in `step7-scale.jsonl` comes from the index that was missing blocks.
- **Index replacement.** A round counts if every write succeeded and at least one reader finished. For a switch, a reader must also have seen version 1, then 2, then 1 again. The script lists the excluded rounds too. Every failed call in these logs was refused with `Too many requests`.

Some numbers in the article come straight from a raw file:

| Number | File in `results/` |
|---|---|
| 34 runs, 34 different isolates | `step2-isolate-run.jsonl`, `step2-isolate-deployed.jsonl`, field `isolateId` |
| The clock that stands still, the cost of a cache read | `step2-clock.jsonl`, `step2-tick.jsonl` |
| About 1 s of CPU time | `step2-burn.jsonl` |
| `not authorized` for FTS5 and `BEGIN` | `step3-fts.jsonl`, `step3-dbcaps.jsonl` |
| 2 MiB BLOB rejected, 2 MiB query result hanging, 1 MiB reads in sequence and in parallel | `step3-blob.jsonl`, `step3-readsize.jsonl` |
| 9.4 MiB per version (8,000 KiB of vectors, 966 of text, 678 of word lists) | `step7-size.jsonl`, version 1 |
| Database full at about 126 MiB (37 MiB already there plus 93 BLOBs of 1,000,000 bytes) | `step7-size.jsonl`, `step7-full.jsonl` |
| 56 of 79 blocks and six failed runs | `step7-build.jsonl`, version 7, float32, first attempt |

## What the checks cover

- **Every search** checks three things: the number of vectors scanned, the ID of the nearest chunk and the index version in the returned texts. It doesn't check the BM25 ranking or the final five.
- **`step7_verify_order.mjs`** runs the deployed search code on an in-memory SQLite database and compares the first ten IDs of both rankings, before merging, with hashes saved on the platform. It shows that the results can be reproduced, not that the ranking is good. It needs `node:sqlite`, and warnings about an experimental feature are normal.
- **`python scripts/bm25_local.py`** (Python 3) compares the BM25 scores from the platform with SQLite FTS5 on 20 short texts and eight queries. The order matches in all eight.

The data is synthetic, so nothing here measures search quality. The limits were fixed before the first measurement and are described in the [methodology](../../docs/benchmark.md). It is in Russian, like the [full report](../../docs/benchmark-results.md).

## Run it on your own bot

The live benchmark needs a separate test bot with Serverless turned on in @BotFather, and its CLI access token. Don't use a bot you care about. `tgcloud push` replaces the bot's cloud modules with the ones in this folder, `tgcloud run` works with the bot's real database, and `tasks/x7_full` is there to fill that database until writes fail. The runs here stayed within 20,000 chunks and ten parallel requests. Please keep to the same limits and stop when the platform answers `RATE_LIMITED`. The code comments and the Mini App are in Russian, and there is no step-by-step guide for a live run yet.

## License

Code is under [MIT](../../LICENSE), text and results under [CC BY 4.0](../../LICENSE-CC-BY-4.0.txt). [LICENSING.md](../../LICENSING.md) has the details and the exceptions.
