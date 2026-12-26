"""Сверяет BM25 стенда с независимой реализацией: SQLite FTS5 на тех же 902 текстах.

Сравнивает набор найденных фрагментов, все баллы и порядок первых 50. Балл в FTS5 отрицательный.

Таблица Unicode в SQLite старая: 22 новых эмодзи из одного фрагмента она считает словами.
Это меняет среднюю длину, а с ней и все баллы. Поэтому знаки (категории S*) явно объявлены разделителями.
"""
import json
import pathlib
import sqlite3
import sys
import unicodedata

HERE = pathlib.Path(__file__).resolve().parent
BUILD = HERE / "../iteration-1/local/builds/f3036df2bc514286972fc1ff21291ba0eaf8834c9306663bf56d8e8c9420d3cc"
LIMIT = 1e-9

lines = (BUILD / "chunks.jsonl").read_text("utf-8").rstrip("\n").split("\n")
texts = [json.loads(x)["text"] for x in lines]
signs = "".join(sorted({c for t in texts for c in t if ord(c) > 127 and unicodedata.category(c)[0] == "S"}))
plain = "--plain" in sys.argv  # без поправки на эмодзи, чтобы увидеть исходное расхождение
db = sqlite3.connect(":memory:")
db.execute(f"""CREATE VIRTUAL TABLE t USING fts5(body, tokenize="unicode61 remove_diacritics 0 tokenchars '_'{'' if plain else f" separators '{signs}'"}")""")
db.executemany("INSERT INTO t(rowid, body) VALUES (?, ?)", enumerate(texts, 1))

worst, compared, empty, failed, moved = 0.0, 0, [], [], []
queries = json.loads((HERE / "local/bm25-full.json").read_text("utf-8"))
for q in queries:
    match = " OR ".join(f'"{w}"' for w in q["words"])
    fts = {i: -s for i, s in db.execute("SELECT rowid, bm25(t) FROM t WHERE t MATCH ?", (match,))}
    ours = {i: s for i, s in q["hits"]}
    if not ours:
        empty.append(q["id"])
    if fts.keys() != ours.keys():
        failed.append((q["id"], "разные фрагменты", len(fts), len(ours)))
        continue
    gap = max((abs(fts[i] - ours[i]) for i in ours), default=0.0)
    worst, compared = max(worst, gap), compared + len(ours)
    if gap > LIMIT:
        failed.append((q["id"], "баллы", gap))
    top = [i for i, _ in q["hits"][:50]]
    theirs = sorted(fts, key=lambda i: (-fts[i], i))[:50]
    if top != theirs:
        # Перестановка допустима только среди практически равных баллов
        tie = all(abs(ours[a] - ours[b]) <= LIMIT for a, b in zip(top, theirs))
        moved.append((q["id"], sum(a != b for a, b in zip(top, theirs)), "равные баллы" if tie else "ОШИБКА"))
        if not tie:
            failed.append((q["id"], "порядок"))
print(f"SQLite {sqlite3.sqlite_version}, фрагментов {len(lines)}, запросов {len(queries)}, баллов сравнено {compared}")
print(f"наибольшее расхождение {worst:.1e}, пустые списки: {', '.join(empty) or 'нет'}")
print(f"порядок первых 50 отличается у {len(moved)} запросов: {moved}")
print("СОВПАЛО" if not failed else f"РАСХОЖДЕНИЯ: {len(failed)}, первые: {failed[:5]}")
raise SystemExit(bool(failed))
