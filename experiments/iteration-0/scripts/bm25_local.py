"""Сверяет собственный BM25 платформы с локальным FTS5 (слова через OR)."""
import json, pathlib, re, sqlite3
root = pathlib.Path(__file__).resolve().parent.parent
data = json.loads((root / "data/corpus20.json").read_text("utf-8"))
res = json.loads((root / "results/step3-ownbm25.jsonl").read_text("utf-8").strip().splitlines()[-1])["result"]["search"]
c = sqlite3.connect(":memory:")
c.execute("""CREATE VIRTUAL TABLE t USING fts5(title, body, tokenize="unicode61 tokenchars '_'")""")
c.executemany("INSERT INTO t(rowid,title,body) VALUES(?,?,?)", data["docs"])
bad = 0
for q, r in res:
    m = " OR ".join(f'"{w}"' for w in dict.fromkeys(re.findall(r"\w+", q.lower())))
    loc = [(a, -s) for a, s in c.execute("SELECT rowid, bm25(t,2.0,1.0) s FROM t WHERE t MATCH ?", (m,))]
    loc.sort(key=lambda x: (-round(x[1], 9), x[0])); r = sorted(r, key=lambda x: (-round(x[1], 9), x[0]))
    same = [a for a, _ in loc] == [a for a, _ in r]; bad += not same
    print("SAME" if same else "DIFF", f"maxdiff={max([abs(a[1]-b[1]) for a, b in zip(loc, r)], default=0):.1e}", ascii(q), [a for a, _ in r])
print("local", sqlite3.sqlite_version, "mismatches:", bad)
