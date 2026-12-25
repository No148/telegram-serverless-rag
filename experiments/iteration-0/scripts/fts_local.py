"""Сверяет выдачу FTS5 платформы с локальным SQLite на тех же 20 строках."""
import json, pathlib, sqlite3
root = pathlib.Path(__file__).resolve().parent.parent
data = json.loads((root / "data/corpus20.json").read_text("utf-8"))
last = json.loads((root / "results/step3-fts.jsonl").read_text("utf-8").strip().splitlines()[-1])["result"]
opts = {"default": "unicode61", "ident": "unicode61 tokenchars '_'", "porter": "porter unicode61 tokenchars '_'", "trigram": "trigram"}
print("local", sqlite3.sqlite_version, "platform", last["version"])
for name, tok in opts.items():
    c = sqlite3.connect(":memory:")
    c.execute(f'CREATE VIRTUAL TABLE t USING fts5(title, body, tokenize="{tok}")')
    c.executemany("INSERT INTO t(rowid,title,body) VALUES(?,?,?)", data["docs"])
    remote = last["variants"][name]
    if not remote["create"]["ok"]:
        print(name, "FAIL", remote["create"]["error"]); continue
    for q in data["queries"]:
        loc = c.execute("SELECT rowid, bm25(t,2.0,1.0) FROM t WHERE t MATCH ? ORDER BY bm25(t,2.0,1.0), rowid", (q,)).fetchall()
        rem = remote["search"][q]
        if not rem["ok"]:
            print(name, q, "FAIL", rem["error"]); continue
        r = rem["value"]
        same = [a for a, _ in loc] == [a for a, _ in r]
        diff = max([abs(a[1] - b[1]) for a, b in zip(loc, r)], default=0)
        print(f"{name:8} {'SAME' if same else 'DIFF'} maxdiff={diff:.1e} {q!a}: {[a for a, _ in r]}")
