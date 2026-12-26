"""Build deterministic, section-local search fragments."""
import argparse
import math
import re
from collections import Counter
from statistics import median

from sections import anchors, extract
from sources import LOCAL, URLS, encode, fetch, load, publish, sha


def units(section):
    for idx, block in enumerate(section["blocks"]):
        if block["kind"] == "table":
            header = " | ".join(block["columns"])
            for row, values in enumerate(block["rows"]):
                yield (idx, row), " | ".join(values), header, values[0]
        else:
            yield (idx, None), block["text"], "", ""


def split_at(text, room):
    if len(text) <= room:
        return len(text)
    for pattern in (r"[.!?]\s+|\n", r"\s+"):
        matches = list(re.finditer(pattern, text[:room]))
        if matches and matches[-1].end() >= room // 2:
            return matches[-1].end()
    return 0


def tokens(text):
    return re.findall(r"\w+", text.lower())


def chunk(section, limit):
    title = " > ".join(section["title_path"])
    chunks = []
    sid = section["section_id"]
    spans = []
    text = title

    def flush():
        dl = len(tokens(text))
        ordinal = len(chunks)
        cid = f"{sid}:{ordinal}:{sha(text.encode())}"
        if not spans or len(text) > limit or dl > 255:
            raise ValueError(f"{cid} {section['url']} chars={len(text)} tokens={dl}")
        chunks.append(dict(chunk_id=cid, section_id=sid, ordinal=ordinal, text=text, spans=spans))

    for (idx, row), value, header, field in units(section):
        start = 0
        while start < len(value):
            prefix = "\n"
            if header and (not spans or spans[-1]["block"] != idx):
                prefix += header + "\n"
            if start and header:
                columns = section["blocks"][idx]["rows"][row]
                offset = 0
                for col, cell in enumerate(columns):
                    offset += len(cell) + 3
                    if start < offset:
                        break
                if col:
                    prefix += field + " | " * col
            room = limit - len(text) - len(prefix)
            if spans and len(value) - start > room:
                flush()
                text, spans = title, []
                continue
            size = split_at(value[start:], room) if room > 0 else 0
            if not size:
                raise ValueError(f"{section['url']} block {idx}, row {row}: cannot split")
            text += prefix
            spans.append(dict(block=idx, row=row, start=start, end=start + size, offset=len(text)))
            text += value[start:start + size]
            start += size
    if spans:
        flush()
    verify(section, chunks)
    return chunks


def verify(section, chunks):
    expected = {key: value for key, value, _, _ in units(section)}
    restored = {}
    for c in chunks:
        for s in c["spans"]:
            key = s["block"], s["row"]
            prev = restored.get(key, "")
            if len(prev) != s["start"]:
                raise ValueError(f"non-contiguous span {key}")
            off = s["offset"]
            restored[key] = prev + c["text"][off:off + s["end"] - s["start"]]
    if restored != expected:
        raise ValueError(f"lost text: {section['section_id']}")


def distribution(values):
    values = sorted(values)
    return dict(median=median(values), p95=values[math.ceil(.95 * len(values)) - 1], max=max(values))


def build(sid, limit=1200, root=LOCAL):
    pages = load(sid, root)
    targets = {URLS[k]: anchors(p) for k, p in pages.items()}
    sections, chunks, report = [], [], {}
    for key, page in pages.items():
        found, report[key] = extract(key, page, targets)
        sections.extend(found)
        before = len(chunks)
        for section in found:
            chunks.extend(chunk(section, limit))
        report[key]["chunks"] = len(chunks) - before
    if len(set(s["section_id"] for s in sections)) != len(sections):
        raise ValueError("duplicate section")
    stats = dict(n=len(chunks), chars=distribution(len(c["text"]) for c in chunks),
                 bytes=distribution(len(c["text"].encode()) for c in chunks),
                 tokens=distribution(len(tokens(c["text"])) for c in chunks))
    report["stats"] = stats
    report["chunks_per_section"] = Counter(c["section_id"] for c in chunks)
    files = {f"{key}.jsonl": b"".join(encode(item) + b"\n" for item in items)
             for key, items in [("sections", sections), ("chunks", chunks)]}
    manifest = dict(snapshot_id=sid, format_version=1, limit=limit,
                    sections_sha256=sha(files["sections.jsonl"]), chunks_sha256=sha(files["chunks.jsonl"]))
    cid = sha(encode(manifest))
    files.update({"manifest.json": encode(manifest), "report.json": encode(report)})
    publish(root / "builds", cid, files)
    return cid, stats


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    commands = cli.add_subparsers(dest="cmd", required=True)
    commands.add_parser("fetch")
    builder = commands.add_parser("build")
    builder.add_argument("--snapshot", required=True)
    builder.add_argument("--limit", type=int, default=1200)
    args = cli.parse_args()
    if args.cmd == "fetch":
        print(fetch())
    else:
        print(*build(args.snapshot, args.limit))
