import json
import tempfile
import unittest
from pathlib import Path

from questions import DEV, check, freeze, load_build, read, review
from sources import encode, sha


def section(key, text="text"):
    blocks = [dict(kind="p", text=text), dict(kind="table", columns=["a"], rows=[["x"]])]
    return dict(section_id=key, blocks=blocks, content_hash=sha(encode(blocks)))


def build(root, sections, limit):
    data = b"".join(encode(s) + b"\n" for s in sections)
    manifest = dict(snapshot_id="snap", limit=limit, sections_sha256=sha(data))
    cid = sha(encode(manifest))
    folder = root / "builds" / cid
    folder.mkdir(parents=True)
    (folder / "manifest.json").write_bytes(encode(manifest))
    (folder / "sections.jsonl").write_bytes(data)
    return cid


class Questions(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.sections = [section("api:a"), section("api:b", "other"), section("faq:c", "third")]
        self.builds = [build(self.root, self.sections, n) for n in (1200, 1100)]
        self.manifest, self.map = load_build(self.builds[0], self.root)

    def evidence(self, *keys):
        return [dict(section_id=k, content_hash=self.map[k]["content_hash"], places=[dict(block=0, row=None)]) for k in keys]

    def record(self, rid, kind="exact", *groups):
        r = dict(id=rid, schema_version=1, lang="en", question="Invented?", type=kind, origin="composed",
                 family_id=rid, action="answer", facts=[dict(fact="f", evidence=self.evidence(*g)) for g in groups],
                 **{k: self.manifest[k] for k in ("snapshot_id", "sections_sha256")})
        if kind == "refusal":
            r.update(action="refuse", reason="r", boundary="b", checked_terms=["t"])
        return r

    def dataset(self, prefix):
        groups = {"multi": [["api:a"], ["api:b"]], "refusal": []}
        return [self.record(f"{prefix}-{kind}-{i}", kind, *groups.get(kind, [["api:a", "faq:c"]]))
                for kind, n in DEV.items() for i in range(n)]

    def save(self, name, records):
        path = self.root / name
        path.write_bytes(b"".join(encode(r) + b"\n" for r in records))
        return path

    def test_broken_records(self):
        good = self.record("q", "exact", ["api:a"])
        check([good], self.manifest, self.map)
        cases = [dict(facts=[]), dict(facts=[dict(fact="f", evidence=[])]), dict(action="refuse"), dict(type="refusal"),
                 dict(snapshot_id="x"), dict(question="Вопрос?"), dict(question=" "), dict(extra=1), dict(type="multi")]
        for change in cases:
            with self.subTest(change), self.assertRaises(ValueError):
                check([{**good, **change}], self.manifest, self.map)
        for change in (dict(section_id="api:zzz"), dict(content_hash="0"), dict(places=[]),
                       dict(places=[dict(block=9, row=None)]), dict(places=[dict(block=1, row=None)]),
                       dict(places=[dict(block=1, row=1)])):
            bad = json.loads(encode(good))
            bad["facts"][0]["evidence"][0].update(change)
            with self.subTest(change), self.assertRaises(ValueError):
                check([bad], self.manifest, self.map)
        with self.assertRaisesRegex(ValueError, "duplicate"):
            check([good, good], self.manifest, self.map)
        with self.assertRaisesRegex(ValueError, "one section"):
            check([self.record("m", "multi", ["api:a", "api:b"], ["api:a"])], self.manifest, self.map)
        with self.assertRaisesRegex(ValueError, "incomplete refusal"):
            check([{**self.record("r", "refusal"), "boundary": ""}], self.manifest, self.map)

    def test_review(self):
        records = [self.record("a", "exact", ["api:a", "faq:c"]), self.record("b", "exact", ["api:b"]), self.record("r", "refusal")]
        added = {**self.map, "serverless:z": section("serverless:z")}
        changed = {**self.map, "faq:c": section("faq:c", "edited")}
        for current, expected in ((dict(self.map), []), (added, ["r"]), (changed, ["a", "r"])):
            self.assertEqual(review(records, self.map, current), expected)

    def test_line_endings(self):
        path = self.root / "x.jsonl"
        for data in (b"{}\r\n", b"\xef\xbb\xbf{}\n", b"{}"):
            path.write_bytes(data)
            with self.assertRaises(ValueError):
                read(path)

    def test_freeze(self):
        (self.root / "hold").mkdir()
        dev, hold = self.save("dev.jsonl", self.dataset("d")), self.save("hold/holdout.jsonl", self.dataset("h"))

        def run(builds=self.builds):
            return freeze(dev, hold, builds, self.root, self.root / "backup")

        with self.assertRaisesRegex(ValueError, "two builds"):
            run(self.builds[:1])
        with self.assertRaisesRegex(ValueError, "different sections"):
            run([self.builds[0], build(self.root, self.sections[:2], 1100)])
        shared = self.dataset("h")
        shared[0]["family_id"] = self.dataset("d")[0]["family_id"]
        self.save("hold/holdout.jsonl", shared)
        with self.assertRaisesRegex(ValueError, "family_id"):
            run()
        self.save("hold/holdout.jsonl", self.dataset("h"))
        receipt = run()
        self.assertEqual(receipt["holdout_sha256"], sha(hold.read_bytes()))
        self.assertNotIn("Invented", json.dumps(receipt))
        self.assertEqual((self.root / "backup" / receipt["holdout_sha256"] / "holdout.jsonl").read_bytes(), hold.read_bytes())
        with self.assertRaisesRegex(ValueError, "already frozen"):
            run()


class Development(unittest.TestCase):
    def test_dev_file(self):
        records = read(Path(__file__).resolve().parent / "data/dev.jsonl")
        self.assertEqual({t: sum(r["type"] == t for r in records) for t in DEV}, DEV)
        self.assertEqual(sum(r["lang"] == "ru" for r in records), 10)
