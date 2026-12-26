# Benchmarking Hybrid Search on Telegram Serverless

I'm building a Telegram bot that helps developers find the right section of the Bot API docs. A query might be as short as `sendMediaGroup`. Or it might be "How do I send a few photos as one album?"

I want both queries to lead to the same section. I can look up a method name directly. For the album question, I'd like to search by meaning too. Hybrid search does both and merges the results. I haven't tested whether the bot can find `sendMediaGroup` from that question yet.

To search by meaning, the bot compares a vector for the question with a vector for every chunk of the docs. At 1,024 dimensions, a single float32 vector takes 4 KiB. Two thousand take just under 8 MiB. How long would it take to read them all from SQLite on every search and score them in JavaScript?

[Telegram Serverless](https://core.telegram.org/bots/serverless) runs bot code in V8 isolates alongside a SQLite database. In the benchmark, each search read the vectors with eight parallel queries, so five searches could have up to 40 reads in flight. At the 95th percentile, reading the vectors took 40 ms for one search at a time and 88 ms for five. Scoring took 6 ms at p95 in both runs.

Even with five concurrent searches, the endpoint took 118 ms at p95, well within my 500 ms budget. So the first version of the bot will search inside Telegram, without a separate vector database. I didn't benchmark one for comparison.

## What counted as a search

Each request generated a synthetic query vector inside the timed section. The code ranked synthetic text by keyword with BM25, scanned the vectors, merged both rankings and fetched the five highest-ranked chunks. No embedding or language model ran. In the real bot, turning a question into a vector will take an outside call, and that time comes on top.

The docs I plan to index should come to about 970 chunks. The test index held 2,000, about twice that. Its texts are shorter than the real ones will be, so keyword search and text fetching should take longer on the real docs.

Each query vector was a distorted copy of a stored one, so its nearest chunk was known. The benchmark checked how many vectors it scanned, which chunk came first by similarity and which index version appeared in the returned texts. Those checks could miss a wrong keyword ranking or a change in the final five.

The budget was 500 ms at p95. Even the full round trip, measured from Asia in a Telegram Desktop Mini App, stayed under it. In the table, "endpoint" is the time inside the function that the Mini App calls.

| Workload | Searches | Endpoint p95 | Mini App round trip p95 |
|---|---:|---:|---:|
| One at a time | 300 | 71 ms | 307 ms |
| 60 batches of five | 300 | 118 ms | 362 ms |

A control endpoint returned a similar amount of data without running a search. With one request at a time, its p95 was 4 ms on the platform and 247 ms from the Mini App.

Two of the 600 round trips did go over 500 ms, at 713 and 731 ms. Each was the first request of its series and spent less than 80 ms in the endpoint.

> **How I applied the 500 ms limit**
>
> I fixed the budget and [this rule](../../docs/benchmark.md) (in Russian) before the first measurement. The distance to the server isn't the search's fault, but waiting in a queue could be. So for each request I dropped the usual time spent outside the endpoint and kept anything above it:
>
> ```text
> outside  = round trip - endpoint
> usual    = median outside time, one request at a time
> adjusted = endpoint + max(0, outside - usual)
> ```
>
> The p95 of these adjusted times is 76 ms one at a time and 128 ms in batches of five. The time outside covers the network and everything else I can't see, so it doesn't measure queueing on its own.

The searches ran on December 25 and 26, 2026, with `@tgcloud/cli` 0.3.0, in three rounds of 100 per workload. The third round came 11 hours after the second. In every batch, all five searches overlapped. There were no errors or failed checks, but 300 clean searches per workload can't rule out an error rate just under 1%.

## Reading eight vector blocks

I can't count on vectors staying in memory. In 34 test runs, [from the CLI](../../experiments/iteration-0/results/step2-isolate-run.jsonl) and as [background tasks](../../experiments/iteration-0/results/step2-isolate-deployed.jsonl), I never saw an isolate reused. So every search reads all the vectors again.

SQLite's full-text search wasn't available either. Creating an FTS5 table [failed](../../experiments/iteration-0/results/step3-fts.jsonl) with `not authorized`, so BM25 runs in JavaScript over a table that keeps one list of chunks per word.

A search goes through six stages:

1. **Setup.** Read the active index version and generate the query vector.
2. **BM25.** Score chunks by keyword and keep the top 50. Rare words count for more, and long chunks don't win just by being long.
3. **Read vectors.** Load eight BLOBs of up to 256 vectors each, in parallel.
4. **Score vectors.** Compare every vector with the query and keep the top 50. All vectors are scaled to length 1, so cosine similarity is a plain dot product.
5. **Merge (RRF).** Reciprocal rank fusion gives a chunk `1 / (60 + rank)` for its place in each list and adds the two up. Third place in both lists scores 0.0317. First place in only one scores 0.0164.
6. **Fetch texts.** Load the five best chunks.

Here is stage 3, simplified from [`readVectors`](../../experiments/iteration-0/tgcloud/lib/hybrid.js#L116-L123):

```js
async function readBlocks(version, chunks) {
  const blocks = new Array(Math.ceil(chunks / 256));
  let next = 0;
  const worker = async () => {
    while (next < blocks.length) {
      const k = next++;
      const [[blob]] = await db.values(
        'SELECT v FROM x7_f32_1024_blk WHERE id = :id',
        { ':id': version * 1e6 + k });
      blocks[k] = blob; // up to 256 vectors, 1 MiB
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return blocks;
}
```

Platform limits set the block size. A 2 MiB BLOB was rejected, and a query that returned 2 MiB hung until the run was killed. In an early test, eight 1 MiB reads took 94 and 98 ms one after another. In parallel they took 39 ms, both times.

Blocks also beat storing one vector per row. Over 100 sequential searches each, the whole search took 52 ms at p95 with blocks and 61 with rows. With int8 blocks it took 42 ms. I kept float32 because there was time to spare, and I haven't tested what int8 does to the results.

`Date.now()` stands still while JavaScript computes and catches up only after I/O, so a loop of 500 million iterations seemed to take 0 ms. An October [comparison of the platform with two VPSs](https://github.com/jabrailkhalil/telegram-serverless-vs-vps) ran into the same clock. The benchmark [reads the cache](../../experiments/iteration-0/tgcloud/lib/clock.js) before every timestamp:

```js
const now = async () => {
  await cache.get('tick');
  return Date.now();
};
```

That read takes 1 ms at the median and 2 ms at p95, and every stage includes one. The 6 ms for scoring is approximate, and the 2 ms for merging is about what the clock itself costs.

## Where the time went

![Bar chart of p95 time per search stage, one search at a time and five at once. Setup 7 and 13 ms, BM25 8 and 16 ms, reading vectors 40 and 88 ms, scoring vectors 6 and 6 ms, merging 2 and 2 ms, fetching texts 5 and 14 ms.](images/timing-breakdown.svg)

<details>
<summary>The same numbers with medians</summary>

| Stage, ms | One at a time, median | One at a time, p95 | Five at once, median | Five at once, p95 |
|---|---:|---:|---:|---:|
| Setup | 6 | 7 | 6 | 13 |
| BM25 | 6 | 8 | 6 | 16 |
| Read vectors | 28 | 40 | 65 | 88 |
| Score vectors | 5 | 6 | 5 | 6 |
| Merge (RRF) | 2 | 2 | 2 | 2 |
| Fetch texts | 4 | 5 | 4 | 14 |
| All six stages | 50 | 66 | 91 | 113 |

The endpoint also checks who is calling, so its total is a few milliseconds higher.

</details>

With five searches at once, reading the vectors is the only stage with a slower median. At p95, the other stages that touch the database slowed down too. The two that only compute, scoring and merging, didn't change.

Percentiles of stages don't add up, but averages do. The average search went from 52 to 92 ms, and reading accounts for 35 of those extra 40 ms.

These numbers don't show why. The time could go to SQLite, to moving 8 MiB into the isolate or to waiting for a turn.

Reading also varied between rounds. One at a time, its p95 was 31 and 32 ms on the first day and 53 ms on the second. In batches of five it was 78, 84 and 95 ms. In a side test of 100 searches, ten at once, the median read reached 130 ms while scoring stayed at 5.

So if the index grows, I'd first look at how much data a search reads, not at the math. To check your own bot, take a timestamp after each stage, then run the same searches one at a time and in batches.

## Scaling a full scan to 20,000 chunks

This was a separate, lighter test: 100 sequential searches per size, against one index version. It timed only the six stages, on a single day, so the numbers don't line up exactly with the main table.

| Chunks | Vector data | Search p95 | Run as |
|---:|---:|---:|---|
| 1,000 | 4 MiB | 41 ms | background tasks |
| 2,000 | 8 MiB | 52 ms | background tasks |
| 5,000 | 20 MiB | 93 ms | CLI runs |
| 10,000 | 39 MiB | 147 ms | CLI runs |
| 20,000 | 78 MiB | 295 ms | CLI runs |

At 20,000 chunks, reading took 236 ms at p95 and scoring took 23. With int8 vectors, a quarter of the data, the whole search took 114 ms at p95. I haven't tried five searches at once at this size. 20,000 was the cap I'd set to keep the load on the platform reasonable, so I didn't go further.

The first attempt at 20,000 failed. The vectors go in as 79 blocks, one per statement. The runs that succeeded wrote 56 of them. Six more stopped with `database or disk is full`, and I don't know how many blocks they wrote.

The incomplete index still answered. All 40 searches against it returned results without an error, and faster than the full index did later, at 234 ms p95. The check on the number of scanned vectors is what caught it. I deleted the int8 copy to free up space, rebuilt the index and measured again. The table shows the second attempt.

## Replacing the index while serving queries

When the docs change, the bot should keep answering while a new index loads. But a search runs several queries. If the active version changes between BM25 and the vector scan, the two rankings describe different texts.

Explicit transactions weren't available in my tests (`BEGIN` failed with `not authorized` too), but a single statement is atomic. So the new version is written next to the old one, and one `UPDATE` makes it active. Each search reads the active version once and uses that number in every query. The old version has to stay until the searches that started on it finish.

I tried this with two versions of 2,000 chunks. In one round, four parallel readers ran 95 searches while the second version was being written. In three more, the active version went from 1 to 2 and back during 227 searches, and every reader that ran saw both switches. No search failed, and all of them passed the checks. I didn't measure how many overlapped a write. The checks could also miss a BM25 list from the wrong version, so that part rests on reading the version once. I counted loading rounds where every write succeeded, and switch rounds where both switches succeeded and at least one reader saw both. The CLI's rate limit rejected some launches, so the three switch rounds had three, four and one of the four planned readers.

With one search at a time, space runs out before time does. One version takes about 9.4 MiB, so two versions of 20,000 chunks would need around 190. My test bot's database was full at about 126 MiB of mixed data. By that arithmetic, two versions of roughly 13,000 chunks would just fit, with no room for anything else. I haven't tested that.

In October, with CLI 0.2.0, [another developer](https://github.com/DaYzTm/telegram-serverless-limits) stored 496 MiB of BLOBs and got about 3 s of CPU time per run. In December, with CLI 0.3.0, I got about 126 MiB and about 1 s. The setups differed, and I don't know what explains the gap. Neither number is an official quota, so check your own bot.

## What I'd ship, and when I'd retest

For this bot I'd ship the simple version: float32 vectors in SQLite, read in full on every search. The price is that each new chunk adds 4 KiB to every search.

I'll repeat the main test and the index swap if the real docs come to more than 1,000 chunks, at twice their actual size. I'll also retest if I pick a model with vectors longer than 1,024 dimensions, or if the platform's limits change.

None of this shows that the bot finds the right section. That's the next test, with real questions in Russian and English like the one about the album.

You can recompute the main table from the saved data, without a Telegram account or keys:

```sh
git clone https://github.com/No148/telegram-serverless-rag.git
cd telegram-serverless-rag/experiments/iteration-0
node scripts/step7_report.mjs page results/step7-page-raw.jsonl
```

The [instructions](../../experiments/iteration-0/README.md) explain the output and cover the other numbers here. The repository also has the [search code](../../experiments/iteration-0/tgcloud/lib/hybrid.js), the [raw results](../../experiments/iteration-0/results/) and the [full report in Russian](../../docs/benchmark-results.md).

If you read BLOBs on Telegram Serverless, how does your read time change when several requests run at once?

*I built this project with AI agents, including the code, the benchmark and this article. I discussed and approved the decisions, and the numbers were rechecked against the raw results.*
