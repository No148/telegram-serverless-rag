"""Независимый расчёт RRF в точных дробях. Код стенда не использует.

    python check.py --lists ../iteration-2/results/dev --rrf results/dev/rrf.jsonl [--dev ../iteration-1/data/dev.jsonl]

Сверяет порядок, места, фрагменты и баллы. С --dev ещё считает метрики по разметке.
"""
import argparse
import hashlib
import json
import os
import sys
from fractions import Fraction
from pathlib import Path

KNOWN = {"82b6456e8ad4e7061aa7de46e9711ce7b6100dc266efa1fe32926f56545d8658",
         "84f347aad6146007936a1de20c2cb9e61300c12cf7d78567d93ff56fa537ff67"}  # отладочная и контрольная


def read(path):
    path = Path(path).resolve()
    if "holdout" in (p.lower() for p in path.parts) and os.environ.get("HOLDOUT") != "open":
        sys.exit("контрольная выборка закрыта до итерации 6")
    data = path.read_bytes()
    return [json.loads(line) for line in data.decode("utf-8").splitlines()], hashlib.sha256(data).hexdigest()


def merge(bm25, dense):
    """[(раздел, балл, место в BM25, место в dense, фрагмент для показа)]"""
    lex = {row[0]: (n, row[2]) for n, row in enumerate(bm25[:20], 1)}
    near = {row[0]: (n, row[2]) for n, row in enumerate(dense[:20], 1)}
    out = []
    for section in lex.keys() | near.keys():
        b, d = lex.get(section), near.get(section)
        score = sum((Fraction(1, 60 + hit[0]) for hit in (b, d) if hit), Fraction(0))
        shown = d if b is None or (d and d[0] <= b[0]) else b
        out.append((section, score, b and b[0], d and d[0], shown[1]))
    return sorted(out, key=lambda x: (-x[1], x[3] is None, x[3] or 0))


def compare(name, want, got):
    if [w[0] for w in want] != [g["section"] for g in got]:
        return f"{name}: порядок не совпал"
    for section, score, b, d, chunk in want:
        g = next(x for x in got if x["section"] == section)
        places = tuple(g[m] and g[m]["place"] for m in ("bm25", "dense"))
        if places != (b, d) or g["chunk"] != chunk:
            return f"{name}: у {section} другие места или фрагмент"
        if abs(Fraction(g["score"]) - score) > Fraction(1, 10**12):
            return f"{name}: у {section} другой балл"
    return None


def metrics(questions, merged):
    hit5 = hit20 = all5 = n = 0
    rr = Fraction(0)
    for q in questions:
        if q["action"] != "answer":
            continue
        n += 1
        order = [x[0] for x in merged[q["id"]]]
        facts = [[order.index(e["section_id"]) + 1 for e in f["evidence"] if e["section_id"] in order] for f in q["facts"]]
        best = min((p for f in facts for p in f), default=999)
        hit5 += best <= 5
        hit20 += best <= 20
        rr += Fraction(1, best) if best <= 10 else 0
        all5 += all(min(f, default=999) <= 5 for f in facts)
    return f"Hit@5 {hit5} из {n}, MRR@10 {float(rr / n):.3f}, Hit@20 {hit20}, все факты @5 {all5}"


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser()
    p.add_argument("--lists", required=True)
    p.add_argument("--rrf", required=True)
    p.add_argument("--dev")
    a = p.parse_args()
    (_, *bm25), bm25_sha = read(Path(a.lists) / "bm25.jsonl")
    (_, *dense), dense_sha = read(Path(a.lists) / "bge.jsonl")
    (head, *rrf), _ = read(a.rrf)
    if head["lists"] != {"bm25": bm25_sha, "bge": dense_sha}:
        sys.exit("rrf.jsonl получен из других списков")
    if not [r["id"] for r in bm25] == [r["id"] for r in dense] == [r["id"] for r in rrf]:
        sys.exit("наборы вопросов не совпали")
    merged = {b["id"]: merge(b["top"], d["top"]) for b, d in zip(bm25, dense)}
    bad = [e for r in rrf if (e := compare(r["id"], merged[r["id"]], r["list"]))]
    if bad:
        sys.exit("\n".join(bad))
    print(f"Совпали {len(rrf)} списков, {sum(map(len, merged.values()))} баллов")
    if a.dev:
        questions, labels = read(a.dev)
        if labels not in KNOWN:
            sys.exit(f"неизвестный файл вопросов, SHA-256 {labels}")
        print(metrics(questions, merged))


if __name__ == "__main__":
    main()
