"""Validate question files, list questions to recheck on another build, freeze the holdout."""
import argparse
import json
import re
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

from compatibility import requires_review
from sources import LOCAL, encode, publish, sha

SCHEMA = 1
TYPES = ("exact", "task", "condition", "multi", "refusal")
KEYS = {"id", "schema_version", "snapshot_id", "sections_sha256", "lang", "question", "type",
        "origin", "family_id", "action", "facts"}
REFUSAL = {"reason", "boundary", "checked_terms"}
DEV = {"exact": 6, "task": 6, "condition": 4, "multi": 2, "refusal": 2}


def read(path):
    data = Path(path).read_bytes()
    if data.startswith(b"\xef\xbb\xbf") or b"\r" in data or not data.endswith(b"\n"):
        raise ValueError(f"{path}: expected UTF-8 without BOM and LF line endings")
    return [json.loads(line) for line in data.decode().splitlines()]


def load_build(cid, root=LOCAL):
    folder = root / "builds" / cid
    manifest = json.loads((folder / "manifest.json").read_bytes())
    data = (folder / "sections.jsonl").read_bytes()
    if sha(encode(manifest)) != cid or sha(data) != manifest["sections_sha256"]:
        raise ValueError(f"corrupt build {cid}")
    return manifest, {s["section_id"]: s for s in map(json.loads, data.decode().splitlines())}


def exists(section, place):
    block = place["block"]
    if not 0 <= block < len(section["blocks"]):
        return False
    rows = section["blocks"][block].get("rows")
    row = place["row"]
    return row is None if rows is None else row is not None and 0 <= row < len(rows)


def check(records, manifest, sections):
    """Raise on the first broken record. Messages name ids only, never question text."""
    seen = set()
    for r in records:
        rid = r.get("id")

        def fail(reason):
            raise ValueError(f"{rid}: {reason}")

        if rid in seen or not rid:
            fail("missing or duplicate id")
        seen.add(rid)
        refusal = r.get("action") == "refuse"
        if r.keys() != KEYS | (REFUSAL if refusal else set()):
            fail("unexpected or missing fields")
        if r["schema_version"] != SCHEMA or r["lang"] not in ("ru", "en") or r["type"] not in TYPES \
                or r["origin"] not in ("composed", "demo", "real") or r["action"] not in ("answer", "refuse"):
            fail("unknown value")
        if any(r[k] != manifest[k] for k in ("snapshot_id", "sections_sha256")):
            fail("another corpus")
        if not r["question"].strip() or not r["family_id"]:
            fail("empty question or family")
        if bool(re.search("[а-яё]", r["question"].lower())) != (r["lang"] == "ru"):
            fail("language mismatch")
        if refusal != (r["type"] == "refusal") or refusal == bool(r["facts"]):
            fail("action contradicts type or facts")
        if refusal and not all(r[k] for k in REFUSAL):
            fail("incomplete refusal")
        for fact in r["facts"]:
            if fact.keys() != {"fact", "evidence"} or not fact["fact"].strip() or not fact["evidence"]:
                fail("empty fact")
            keys = [e["section_id"] for e in fact["evidence"]]
            if len(set(keys)) != len(keys):
                fail("repeated evidence")
            for e in fact["evidence"]:
                section = sections.get(e["section_id"])
                if not section or section["content_hash"] != e["content_hash"]:
                    fail(f"unknown evidence {e['section_id']}")
                if not e["places"] or not all(exists(section, p) for p in e["places"]):
                    fail(f"unknown place in {e['section_id']}")
        if r["type"] == "multi":
            groups = [{e["section_id"] for e in f["evidence"]} for f in r["facts"]]
            if len(groups) < 2 or set.intersection(*groups):
                fail("one section is enough")


def pairs(record):
    return [(e["section_id"], e["content_hash"]) for f in record["facts"] for e in f["evidence"]]


def review(records, original, current):
    """Ids that need a new manual check when the section map changes."""
    old, new = ({k: s["content_hash"] for k, s in m.items()} for m in (original, current))
    return [r["id"] for r in records
            if requires_review(old, new, pairs(r), refusal=r["action"] == "refuse")]


def summary(records):
    return dict(total=len(records), families=len({r["family_id"] for r in records}),
                **{k: dict(sorted(Counter(r[k] for r in records).items())) for k in ("lang", "type", "origin", "action")},
                type_lang=dict(sorted(Counter(f"{r['type']}/{r['lang']}" for r in records).items())),
                sources=dict(sorted(Counter(s for r in records for s in {k.split(":")[0] for k, _ in pairs(r)}).items())))


def freeze(dev_path, holdout_path, builds, root=LOCAL, backup=None):
    """Check both files on two differently cut builds and write an immutable receipt."""
    if len(set(builds)) < 2:
        raise ValueError("two builds with different limits are required")
    dev, holdout = read(dev_path), read(holdout_path)
    loaded = [load_build(cid, root) for cid in builds]
    if len({(m["snapshot_id"], m["sections_sha256"]) for m, _ in loaded}) != 1:
        raise ValueError("builds have different sections")
    if len({m["limit"] for m, _ in loaded}) < 2:
        raise ValueError("builds have the same limit")
    for manifest, sections in loaded:
        check(dev, manifest, sections)
        check(holdout, manifest, sections)
    if Counter(r["type"] for r in dev) != DEV:
        raise ValueError("unexpected dev distribution")
    for key in ("id", "family_id"):
        if {r[key] for r in dev} & {r[key] for r in holdout}:
            raise ValueError(f"dev and holdout share {key}")
    data = Path(holdout_path).read_bytes()
    manifest = loaded[0][0]
    receipt = dict(utc=datetime.now(timezone.utc).isoformat(), schema_version=SCHEMA,
                   snapshot_id=manifest["snapshot_id"], sections_sha256=manifest["sections_sha256"],
                   checked_builds=sorted(builds), dev=summary(dev), holdout=summary(holdout),
                   dev_sha256=sha(Path(dev_path).read_bytes()), holdout_sha256=sha(data))
    target = Path(holdout_path).parent / "receipt.json"
    if target.exists():
        raise ValueError("the holdout is already frozen")
    if backup:
        publish(Path(backup), receipt["holdout_sha256"], {"holdout.jsonl": data, "receipt.json": encode(receipt)})
    target.write_bytes(encode(receipt))
    return receipt


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="cmd", required=True)
    for name in ("check", "review"):
        c = commands.add_parser(name)
        c.add_argument("file")
        c.add_argument("--build", required=True)
        if name == "review":
            c.add_argument("--target", required=True)
    c = commands.add_parser("freeze")
    c.add_argument("--dev", default="data/dev.jsonl")
    c.add_argument("--holdout", default="local/holdout/holdout.jsonl")
    c.add_argument("--builds", nargs="+", required=True)
    c.add_argument("--backup", required=True)
    args = cli.parse_args()
    if args.cmd == "freeze":
        result = freeze(args.dev, args.holdout, args.builds, backup=args.backup)
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        manifest, sections = load_build(args.build)
        records = read(args.file)
        check(records, manifest, sections)
        if args.cmd == "check":
            print(json.dumps(summary(records), ensure_ascii=False, indent=2))
        else:
            print(json.dumps(review(records, sections, load_build(args.target)[1])))
