import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import html5lib

from compatibility import requires_review
from corpus import build, chunk
from sections import anchors, extract, render, table_rows
from sources import EXPECTED, STAMP, URLS, article, fetch, load


def doc(text):
    return html5lib.parseFragment(text, namespaceHTMLElements=False)


def fixture(text="content", stamp=1):
    return (f'<div id="dev_page_content"><p><div>intro</div></p>'
            f'<h3><a name="a"></a>Title</h3><p>{text}</p></div>'
            f'<!-- page generated in {stamp}ms -->\n').encode()


class Snapshots(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        expected = patch.dict(EXPECTED, {k: {"h3": 1} for k in URLS})
        expected.start()
        self.addCleanup(expected.stop)

    def test_repeat_and_tamper(self):
        sid = fetch(self.root, lambda url: fixture())
        self.assertEqual(sid, fetch(self.root, lambda url: fixture(stamp=2.34)))
        self.assertEqual(len(list((self.root / "raw").iterdir())), 2)
        self.assertNotEqual(sid, fetch(self.root, lambda url: fixture("changed")))
        self.assertNotEqual(sid, fetch(self.root, lambda url: fixture("<!-- page generated in 2ms -->content")))
        self.assertEqual(STAMP.sub(b"", fixture())[-1:], b"\n")
        original = next(p for p in self.root.glob("raw/*/page.html") if p.read_bytes() == fixture())
        original.write_bytes(fixture(stamp=2))
        with self.assertRaises(ValueError):
            load(sid, self.root)

    def test_failed_pair(self):
        sid = fetch(self.root, lambda url: fixture())
        with self.assertRaises(ValueError):
            fetch(self.root, lambda url: fixture("new") if url == URLS["api"] else b"error")
        with self.assertRaises(TimeoutError):
            fetch(self.root, unittest.mock.Mock(side_effect=[fixture(), TimeoutError()]))
        self.assertEqual([sid], [p.name for p in (self.root / "snapshots").iterdir()])
        load(sid, self.root)

    def test_rebuild(self):
        sid = fetch(self.root, lambda url: fixture())
        cid, _ = build(sid, root=self.root)
        self.assertEqual(cid, build(sid, root=self.root)[0])
        other = self.root / "other"
        fetch(other, lambda url: fixture(stamp=3))
        self.assertEqual(cid, build(sid, root=other)[0])
        cid2, _ = build(sid, limit=1100, root=self.root)
        self.assertNotEqual(cid, cid2)
        files = [(self.root / "builds" / c / "sections.jsonl").read_bytes() for c in (cid, cid2)]
        self.assertEqual(*files)

    def test_anchors(self):
        def parse(raw):
            page = article("faq", raw)
            return extract("faq", page, {URLS["faq"]: anchors(page)})
        sections, report = parse(fixture('a<img alt="!"><a href="#missing">b</a>'))
        self.assertEqual(sections[0]["url"], URLS["faq"])
        self.assertEqual(sections[1]["blocks"][0]["text"], "a!b")
        self.assertEqual(report["broken"], ["#missing"])
        for data in (fixture().replace(b'name="a"', b''), fixture('<a name="a"></a>')):
            with self.assertRaises(ValueError):
                parse(data)
        before = parse(fixture())[0][-1]
        EXPECTED["faq"] = {"h3": 2}
        after = parse(fixture().replace(b"<h3>", b'<h3 id="b">B</h3><p>new</p><h3>'))[0][-1]
        self.assertEqual(before, after)


class Fragments(unittest.TestCase):
    def chunks(self, text):
        return chunk(dict(title_path=["X"], section_id="api:x", url="x",
                          blocks=[dict(kind="code", text=text)]), 1200)

    def test_lengths(self):
        for total in (1199, 1200, 1201):
            data = "    " + ("🙂" * 595) + " " + "🙂" * (total - 602)
            result = self.chunks(data)
            self.assertEqual(len(result), 1 if total <= 1200 else 2)
        self.chunks("business_connection_id " + "x " * 253)
        with self.assertRaisesRegex(ValueError, "tokens=256"):
            self.chunks("x " * 255)
        with self.assertRaisesRegex(ValueError, "cannot split"):
            self.chunks("x" * 1200)

    def test_table(self):
        t = doc('<table><tr><th colspan="2">A<tr><td rowspan="2">X<td>1<tr><td>2</table>')[0]
        self.assertEqual(list(table_rows(t)), [["A", "A"], ["X", "1"], ["X", "2"]])
        block = dict(kind="table", columns=["A", "B", "C"], rows=[["foo", "bar", "word " * 40]])
        chunks = chunk(dict(title_path=["T"], section_id="k", url="u", blocks=[block]), 90)
        self.assertGreater(len(chunks), 1)
        for c in chunks[1:]:
            self.assertTrue(c["text"].startswith("T\nA | B | C\nfoo |  | word"))
        self.assertEqual(render(doc("<code>bot<token>/method</code>")[0]), "bot<token>/method")


class Compatibility(unittest.TestCase):
    def test_third_source(self):
        old = {"api:x": "a", "faq:y": "b"}
        added = {**old, "serverless:z": "c"}
        for new, expected in [(dict(old), [False, False, False]),
                              (added, [False, False, True]),
                              ({**old, "faq:y": "d"}, [False, True, True]),
                              ({"api:x": "a"}, [False, True, True])]:
            actual = [requires_review(old, new, [pair], refusal=False) for pair in old.items()]
            actual.append(requires_review(old, new, [], refusal=True))
            self.assertEqual(actual, expected)
        self.assertTrue(requires_review(old, {"api:x": "a"}, list(old.items()), refusal=False))
