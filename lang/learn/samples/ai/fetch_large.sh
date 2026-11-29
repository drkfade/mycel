#!/bin/sh
# Build the lesson 16 large dataset from pinned public downloads.
set -eu

if [ "$#" -gt 1 ]; then
    printf 'Usage: sh %s [output-directory]\n' "$0" >&2
    exit 2
fi
out=${1:-mycel-ai-large}
mkdir -p -- "$out"
out=$(cd -- "$out" && pwd)
python3 -c 'import pyarrow.parquet' || {
    printf '%s\n' 'Install pyarrow in your Python environment first: python3 -m pip install pyarrow' >&2
    exit 1
}
mkdir "$out/.fetch.lock" || exit 1
trap 'rmdir "$out/.fetch.lock"' EXIT
trap 'exit 1' HUP INT TERM
if [ -d "$out/splits" ]; then
    printf 'Splits already exist in %s/splits\n' "$out"
    exit 0
fi
mkdir -p "$out/raw"

sha256() {
    if command -v shasum >/dev/null 2>&1; then
        shasum -a 256 < "$1"
    else
        sha256sum < "$1"
    fi
}
matches() {
    checksum=$(sha256 "$1")
    [ "${checksum%% *}" = "$2" ]
}
fetch() {
    url=$1
    file=$out/raw/$2
    size=$3
    expected=$4
    if [ -f "$file" ]; then
        if matches "$file" "$expected"; then return; fi
        printf 'SHA-256 mismatch: %s. Move it aside before retrying.\n' "$file" >&2
        exit 1
    fi
    part=$file.part
    if [ ! -f "$part" ] || [ "$(wc -c < "$part" | tr -d ' ')" -lt "$size" ]; then
        curl --fail --location --retry 3 --continue-at - \
            --proto '=https' --proto-redir '=https' --output "$part" "$url"
    fi
    if ! matches "$part" "$expected"; then
        printf 'SHA-256 mismatch: %s. Move it aside before retrying.\n' "$part" >&2
        exit 1
    fi
    mv "$part" "$file"
}

stories=https://huggingface.co/datasets/roneneldan/TinyStories/resolve/f54c09fd23315a6f9c86f9dc80f725de7d8f9c64
books=https://huggingface.co/datasets/Despina/project_gutenberg/resolve/883396575e060611e74f27f1f331a9eab1c2ca80/fiction_books
fetch "$stories/TinyStoriesV2-GPT4-train.txt?download=true" stories-train.txt 2227753162 6418d412de72888f52b5142c761ac21a582f7d1166f0bfbdb5f03ccfdec90443
fetch "$stories/TinyStoriesV2-GPT4-valid.txt?download=true" stories-val.txt 22502601 6874bae9a4c1a4e7edcf0e53b86c17817e9cf881fc75ff2368da457b80c0585d
fetch "$books/train-00000-of-00003.parquet?download=true" fiction-0.parquet 531511048 c814d38a048697433576bc237e861f7f470818abe64c4ea3a98b91f3f210f7e5
fetch "$books/train-00001-of-00003.parquet?download=true" fiction-1.parquet 537507344 8da95cb1c758573d391374b30e4d24fa3b5e9a7b1091b982d78248ba34f7b15d
fetch "$books/train-00002-of-00003.parquet?download=true" fiction-2.parquet 522885652 bc58e468db9197c25e9fb8f19beb0d2bf3187bb69bd7cabcecc61944de218671

python3 - "$out" <<'PY'
import hashlib
import json
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path
from tempfile import TemporaryDirectory

import pyarrow.parquet as pq

root = Path(sys.argv[1])
raw = root / "raw"
email = re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b")
phone = re.compile(r"\d{3}[-. ]\d{3}[-. ]\d{4}")
modern = re.compile(r"\b(?:ChatGPT|GPT[- ]?\d\w*|LLama[- ]?\d\w*|Gemini[- ]?\d\w*|Claude[- ]?\d\w*|DeepSeek\w*)\b", re.I)
model_terms = ("gpt", "llama", "gemini", "claude", "deepseek")
boilerplate = re.compile(r"project\s+gutenberg|gutenberg\.org|gutenberg-tm|pglaf|pgdp\.net|transcriber.s note|all rights reserved|^\s*(?:produced by|credits:)", re.I)
reserved = re.compile(r"\b(?:posted|distributed|reproduced)\s+with\s+(?:the\s+)?permission\b", re.I)
start = re.compile(r"^\s*\*{3}\s*START OF .*?\*{3}\s*$", re.I | re.M)
end = re.compile(r"^\s*(?:\*{3}\s*END OF .*?\*{3}|End of .*?Project Gutenberg.*)\s*$", re.I | re.M)


def stories(file):
    # A delimiter ends a whole story, including its internal paragraphs.
    with file.open(encoding="utf-8") as stream:
        lines = []
        for line in stream:
            if line.strip() == "<|endoftext|>":
                if lines:
                    yield "".join(lines)
                    lines.clear()
            else:
                lines.append(line)
        if lines:
            yield "".join(lines)


def book_text(text):
    # The standard licence footer discusses permission for other works.
    # Drop it before checking this book for an actual permission notice.
    marker = end.search(text)
    if marker:
        text = text[:marker.start()]
    if reserved.search(text):
        return ""
    marker = start.search(text)
    if marker:
        text = text[marker.end():]
    return "\n\n".join(p for p in re.split(r"\n\s*\n", text) if p and not boilerplate.search(p) and not screened(p))


def screened(text):
    lower = text.lower()
    return (
        "://" in lower or "www." in lower
        or ("@" in text and email.search(text)) or phone.search(text)
        or (any(term in lower for term in model_terms) and modern.search(text))
    )


with TemporaryDirectory(prefix=".prepare-", dir=root) as tmp:
    stage = Path(tmp) / "splits"
    stage.mkdir()
    # Keep the dedup index on disk, since the corpus has millions of stories.
    with sqlite3.connect(Path(tmp) / "seen.sqlite") as db, (
        stage / "train.jsonl"
    ).open("w", encoding="utf-8") as train, (stage / "val.jsonl").open("w", encoding="utf-8") as val:
        db.execute("CREATE TABLE seen (digest BLOB PRIMARY KEY) WITHOUT ROWID")
        stats = {"train": [0, 0], "val": [0, 0]}
        kept_docs = 0

        def write(text, split=None):
            global kept_docs
            text = unicodedata.normalize("NFC", text.strip())
            if not text:
                return
            digest = hashlib.sha256(text.encode("utf-8")).digest()
            if not db.execute("INSERT OR IGNORE INTO seen VALUES (?)", (digest[:16],)).rowcount:
                return
            if split is None:
                split = "val" if int.from_bytes(digest[:4], "big") % 100 == 0 else "train"
            (val if split == "val" else train).write(json.dumps({"text": text}, ensure_ascii=False) + "\n")
            stats[split][0] += 1
            stats[split][1] += len(text)
            kept_docs += 1
            if kept_docs % 10000 == 0:
                db.commit()

        # Read the publisher's validation stories first so exact copies in training go to validation only.
        for text in stories(raw / "stories-val.txt"):
            if not screened(text):
                write(text, "val")
        for text in stories(raw / "stories-train.txt"):
            if not screened(text):
                write(text, "train")
        story_docs = kept_docs
        for i in range(3):
            shard = raw / f"fiction-{i}.parquet"
            for batch in pq.ParquetFile(shard).iter_batches(columns=["text"], batch_size=8, use_threads=False):
                for text in batch.column(0).to_pylist():
                    if text:
                        write(book_text(text))
        if story_docs == 0 or kept_docs == story_docs:
            raise SystemExit("Expected usable text from both TinyStories and the fiction books")
        print(f"Kept {story_docs:,} stories and {kept_docs - story_docs:,} books")

    attribution = """TinyStories V2 by Ronen Eldan and Yuanzhi Li, CDLA-Sharing-1.0
Source: https://huggingface.co/datasets/roneneldan/TinyStories/tree/f54c09fd23315a6f9c86f9dc80f725de7d8f9c64
License: https://cdla.dev/sharing-1-0/

Fiction books curated by Despina Christou and Grigorios Tsoumakas, source dataset marked MIT.
Underlying book texts are U.S. public-domain fiction from Project Gutenberg.
Source: https://huggingface.co/datasets/Despina/project_gutenberg/tree/883396575e060611e74f27f1f331a9eab1c2ca80
Terms: https://www.gutenberg.org/policy/license.html

Changes: text only, cleaned and normalized, contact patterns screened, exact duplicates
removed, then exported by whole story or book. Source validation has priority for stories.
See https://ol1x.xyz/mycel/learn/ai/data/ for the source and split details.
"""
    (stage / "SOURCES.txt").write_text(attribution, encoding="utf-8")
    for split, (docs, chars) in stats.items():
        if docs == 0:
            raise SystemExit(f"Empty {split} split")
        print(f"{split}: {docs:,} documents, {chars:,} text characters, about {chars // 4:,} tokens")
    stage.rename(root / "splits")
PY
