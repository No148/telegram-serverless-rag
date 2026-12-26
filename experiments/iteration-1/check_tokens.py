"""Compare every fragment with the real JavaScript tokenizer."""
import json
import subprocess
import sys
from pathlib import Path

from corpus import tokens

js = Path(__file__).resolve().parent.parent / "iteration-0/tgcloud/lib/bm25.js"
program = """
import {readFileSync} from 'node:fs';
const {tokenize} = await import(process.argv[1]);
const texts = JSON.parse(readFileSync(0, 'utf8'));
console.log(JSON.stringify(texts.map(t => tokenize(t).length)));
"""


def check(texts):
    counts = json.loads(subprocess.check_output(
        ["node", "--input-type=module", "-e", program, js.as_uri()],
        input=json.dumps(texts).encode()))
    for i, (text, count) in enumerate(zip(texts, counts, strict=True)):
        if count != len(tokens(text)) or count > 255:
            raise ValueError(f"fragment {i}: JS {count}, Python {len(tokens(text))}")
    print(f"{len(counts)} lengths agree, max {max(counts)}")


if __name__ == "__main__":
    check([json.loads(line)["text"] for line in Path(sys.argv[1]).read_bytes().splitlines()])
