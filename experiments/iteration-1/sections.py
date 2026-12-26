"""Extract addressable sections, preserving table cells and code."""
from collections import Counter
from urllib.parse import quote, unquote, urldefrag, urljoin

from sources import EXPECTED, URLS, encode, sha


def render(node):
    if not isinstance(node.tag, str):
        return ""
    if node.tag == "img":
        return node.get("alt", "")
    if node.tag == "br":
        return "\n"
    text = (node.text or "") + "".join(render(c) + (c.tail or "") for c in node)
    if node.tag == "token":
        return "<token>" + text
    return text + ("\n" if node.tag in ("li", "p") else "")


def compact(node):
    return " ".join(render(node).split())


def table_rows(table):
    # Expand spans before pairing values with columns.
    pending = {}
    for row in table.iter("tr"):
        cells = {}
        for col, (left, value) in list(pending.items()):
            cells[col] = value
            if left == 1:
                del pending[col]
            else:
                pending[col] = (left - 1, value)
        col = 0
        for cell in row:
            if cell.tag not in ("th", "td"):
                continue
            while col in cells:
                col += 1
            height = int(cell.get("rowspan", "1"))
            width = int(cell.get("colspan", "1"))
            if min(height, width) < 1:
                raise ValueError("unsupported table span")
            for _ in range(width):
                if col in cells:
                    raise ValueError("overlapping cells")
                cells[col] = compact(cell)
                if height > 1:
                    pending[col] = (height - 1, cells[col])
                col += 1
        yield [cells[i] for i in range(len(cells))]
    if pending:
        raise ValueError("unfinished rowspan")


def blocks(node):
    if node.tag == "table":
        rows = list(table_rows(node))
        if len(rows) < 2 or not node.findall(".//th") or any(len(r) != len(rows[0]) for r in rows):
            raise ValueError("invalid table")
        yield {"kind": "table", "columns": rows[0], "rows": rows[1:]}
    elif node.tag in ("ul", "ol"):
        for i, item in enumerate(node.findall("li"), 1):
            marker = "-" if node.tag == "ul" else f"{i}."
            yield {"kind": "item", "text": marker + " " + compact(item)}
    elif node.tag == "pre":
        yield {"kind": "code", "text": render(node)}
    elif compact(node):
        yield {"kind": node.tag, "text": compact(node)}


def anchors(page):
    return Counter(value for x in page.iter() for value in
                   {x.get("id"), x.get("name") if x.tag == "a" else None} if value)


def extract(key, page, targets):
    url = URLS[key]
    report = dict(headings=EXPECTED[key], tables=0, excluded=[], broken=[], external=0,
                  images_with_alt=0, headings_without_body=[], blocks=0)
    for link in (a for n in page if n.get("class") != "dev_page_nav_wrap" for a in n.iter("a")):
        href = link.get("href")
        if href:
            dest, anchor = urldefrag(urljoin(url, href))
            if dest not in targets:
                report["external"] += 1
            elif anchor and not targets[dest][unquote(anchor)]:
                report["broken"].append(href)
    path = {}
    anchor = "intro"
    body = []
    sections = []

    def finish():
        if not body:
            report["headings_without_body"].append(anchor)
            return
        titles = list(path.values()) or ["Bot API" if key == "api" else "Bots FAQ"]
        sections.append(dict(section_id=f"{key}:{anchor}", source=key, title_path=titles,
                             url=url + ("#" + quote(anchor, safe="") if path else ""),
                             blocks=body, content_hash=sha(encode([titles, body]))))

    if (page.text or "").strip():
        raise ValueError("unhandled article text")
    for pos, node in enumerate(page):
        if (node.tail or "").strip():
            raise ValueError(f"{key}:{pos}: unhandled text after block")
        if not isinstance(node.tag, str) or node.tag == "hr":
            continue
        if node.get("class") == "dev_page_nav_wrap":
            report["excluded"].append([pos, "navigation"])
            continue
        for img in node.iter("img"):
            if img.get("alt"):
                report["images_with_alt"] += 1
            else:
                report["excluded"].append([pos, "no alt", img.get("src")])
        if node.tag in EXPECTED[key]:
            finish()
            body = []
            link = node.find("a[@name]")
            anchor = link.get("name") if link is not None else node.get("id")
            if not anchor or targets[url][anchor] != 1 or anchor == "intro":
                raise ValueError(f"{key}:{pos}: missing or ambiguous anchor {anchor}")
            level = int(node.tag[1])
            path = {k: v for k, v in path.items() if k < level}
            path[level] = compact(node)
            continue
        if node.tag not in ("p", "div", "blockquote", "ul", "ol", "table", "pre"):
            raise ValueError(f"unexpected block {node.tag}")
        report["tables"] += int(node.tag == "table")
        body.extend(blocks(node))
    finish()
    if len(sections) + len(report["headings_without_body"]) != sum(EXPECTED[key].values()) + 1:
        raise ValueError("unhandled nested heading")
    if key == "api" and "h6" in EXPECTED[key] and not {"markdownv2-style", "html-style"} <= targets[url].keys():
        raise ValueError("missing formatting anchors")
    report["sections"] = len(sections)
    report["blocks"] = sum(len(s["blocks"]) for s in sections)
    return sections, report
