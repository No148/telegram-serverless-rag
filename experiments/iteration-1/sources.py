"""Immutable snapshots of the two Telegram documentation pages."""
import hashlib
import json
import re
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPRedirectHandler, build_opener

import html5lib

LOCAL = Path(__file__).resolve().parent / "local"
URLS = {k: "https://core.telegram.org/bots/" + k for k in ("api", "faq")}
EXPECTED = {"api": {"h3": 14, "h4": 636, "h6": 7}, "faq": {"h3": 4, "h4": 16}}
STAMP = re.compile(rb"<!-- page generated in \d+(?:\.\d+)?ms -->(?=\s*\Z)")


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode()


def sha(data):
    return hashlib.sha256(data).hexdigest()


def article(key, data):
    root = html5lib.parse(data.decode(), namespaceHTMLElements=False)
    pages = root.findall(".//*[@id='dev_page_content']")
    if len(pages) != 1:
        raise ValueError(f"{key}: missing or ambiguous article")
    counts = Counter(x.tag for x in pages[0].iter() if x.tag in ("h3", "h4", "h6"))
    if counts != EXPECTED[key]:
        raise ValueError(f"{key}: unexpected headings {counts}")
    return pages[0]


class DirectOnly(HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("unexpected redirect")


def download(url):
    for attempt in range(3):
        try:
            with build_opener(DirectOnly).open(url, timeout=20) as r:
                if r.url != url or r.status != 200 or r.headers.get_content_type() != "text/html":
                    raise ValueError(f"unexpected response for {url}")
                return r.read()
        except OSError as exc:
            if attempt == 2 or (isinstance(exc, HTTPError) and exc.code not in (429, 500, 502, 503, 504)):
                raise
            time.sleep(2 ** attempt)


def snapshot_id(records):
    return sha(encode([(k, URLS[k], records[k]["content_sha256"]) for k in URLS]))


def publish(parent, name, files):
    parent.mkdir(parents=True, exist_ok=True)
    dest = parent / name
    if dest.exists():
        for path, data in files.items():
            if (dest / path).read_bytes() != data:
                raise ValueError(f"existing file differs: {dest / path}")
        return
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        stage = Path(tmp) / "stage"
        stage.mkdir()
        for path, data in files.items():
            (stage / path).write_bytes(data)
        stage.rename(dest)


def fetch(root=LOCAL, read=download):
    records, blobs = {}, {}
    for key, url in URLS.items():
        raw = read(url)
        clean = STAMP.sub(b"", raw)
        page = article(key, clean)
        version = re.search(r"\bBot API (\d+\.\d+)", " ".join(page.itertext())) if key == "api" else None
        records[key] = dict(url=url, utc=datetime.now(timezone.utc).isoformat(),
                            version=version and version[1], size=len(raw),
                            raw_sha256=sha(raw), content_sha256=sha(clean))
        blobs[sha(raw)] = raw
    sid = snapshot_id(records)
    for digest, raw in blobs.items():
        publish(root / "raw", digest, {"page.html": raw})
    files = {"manifest.json": encode(records)}
    publish(root / "receipts", sha(files["manifest.json"]), files)
    if not (root / "snapshots" / sid).exists():
        publish(root / "snapshots", sid, files)
    load(sid, root)
    return sid


def load(sid, root=LOCAL):
    if not re.fullmatch("[0-9a-f]{64}", sid):
        raise ValueError("invalid snapshot id")
    records = json.loads((root / "snapshots" / sid / "manifest.json").read_bytes())
    if snapshot_id(records) != sid or records.keys() != URLS.keys():
        raise ValueError("invalid manifest")
    pages = {}
    for k, rec in records.items():
        digest = rec["raw_sha256"]
        if not re.fullmatch("[0-9a-f]{64}", digest) or rec["url"] != URLS[k]:
            raise ValueError("invalid source")
        raw = (root / "raw" / digest / "page.html").read_bytes()
        clean = STAMP.sub(b"", raw)
        if sha(raw) != digest or len(raw) != rec["size"] or sha(clean) != rec["content_sha256"]:
            raise ValueError(f"{k}: corrupt snapshot")
        pages[k] = article(k, clean)
    return pages
