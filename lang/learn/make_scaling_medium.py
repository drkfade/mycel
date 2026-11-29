"""Build the lesson 16 medium release asset from the pinned Standard Ebooks shards.

Pass the directory holding books-0.parquet and books-1.parquet, then the output
directory. Requires pyarrow. The release bundle includes per-book attribution.
"""
import gzip
import hashlib
import re
import sys
import tarfile
from pathlib import Path

import pyarrow.parquet as pq

SHARDS = (
    "09a748932912092d00dffae50f49c91f8d9c122cebb2c8df3b32a63a69c44cf6",
    "2fdc4af4cf4b885523adb952c5df5ae03cc133296009f3f46fb57004bf16f1ee",
)
AUTHORS = set("""
Agatha Christie|Alexandre Dumas|Anthony Trollope|Arthur Conan Doyle|Baroness Orczy|
Charles Dickens|Charlotte Brontë|Edgar Rice Burroughs|Edith Wharton|Émile Gaboriau|
Émile Zola|F. Scott Fitzgerald|Fyodor Dostoevsky|G. K. Chesterton|George Eliot|
H. G. Wells|Henry James|Herman Melville|Jack London|Jane Austen|Joseph Conrad|
Jules Verne|Leo Tolstoy|Maurice Leblanc|P. G. Wodehouse|Robert Louis Stevenson|
Thomas Hardy|Virginia Woolf|Wilkie Collins|Willa Cather
""".replace("\n", "").split("|"))
HELD_AUTHORS = {"Jane Austen", "Thomas Hardy", "Wilkie Collins"}
EXCLUDED = {
    "Heretics", "Orthodoxy", "The Everlasting Man", "What’s Wrong with the World",
    "A Personal Record", "The Mirror of the Sea", "A Confession", "What Is Art?",
    "The Kingdom of God Is Within You", "The Power of Darkness", "Hadji Murád",
    "Typee", "War and Peace", "Short Fiction", "Golf Stories", "Jeeves Stories",
    "Mr. Mulliner Stories", "School Stories", "Ukridge Stories", "Mike",
}
CONTACT = re.compile(r"\b(?:https?://|www\.)|\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b", re.I)
BOILERPLATE = re.compile(r"project\s+gutenberg|standard\s+ebooks|transcriber.s note|all rights reserved", re.I)


def clean(text):
    text = re.split(r"^#+\s+(?:endnotes|colophon|uncopyright|imprint|transcriber.s notes?)\s*$",
                    text, maxsplit=1, flags=re.I | re.M)[0]
    text = re.sub(r"!?\[([^\[\]\n]*)\]\([^()\n]*\)", r"\1", text)
    text = re.sub(r"^ {0,3}(?:#{1,6} +|> *)", "", text, flags=re.M)
    text = re.sub(r"\*\*\*|\*\*|(?<!\w)\*(?=\S)|(?<=\S)\*(?!\w)", "", text)
    text = re.sub(r"\[\^\w+\]", "", text)
    return "\n\n".join(p.strip() for p in re.split(r"\n\s*\n", text)
                       if p.strip() and not CONTACT.search(p) and not BOILERPLATE.search(p))


def main(source, out):
    out.mkdir(parents=True, exist_ok=True)
    totals = {"train": [0, 0, 0], "val": [0, 0, 0]}
    seen = set()
    with (out / "medium-train.txt").open("wb") as train, (out / "medium-val.txt").open("wb") as val, (
        out / "SOURCES.tsv"
    ).open("w", encoding="utf8", newline="\n") as manifest:
        manifest.write("split\tbyte_offset\tbytes\ttitle\tauthor\tsource\n")
        for i, expected in enumerate(SHARDS):
            file = source / f"books-{i}.parquet"
            with file.open("rb") as stream:
                if hashlib.file_digest(stream, "sha256").hexdigest() != expected:
                    raise ValueError(f"SHA-256 mismatch for {file}")
            for batch in pq.ParquetFile(file).iter_batches(batch_size=8, use_threads=False):
                for book in batch.to_pylist():
                    author, title = book["author"], book["title"]
                    if author not in AUTHORS or title in EXCLUDED or not book["language"].startswith("en"):
                        continue
                    if book["link"] in seen:
                        continue
                    seen.add(book["link"])
                    text = clean(book["text"])
                    if not text:
                        continue
                    text += "\n\n"
                    data = text.encode("utf8")
                    split = "val" if author in HELD_AUTHORS else "train"
                    stat = totals[split]
                    if split == "train" and stat[1] + len(data) > 85_000_000:
                        continue
                    (val if split == "val" else train).write(data)
                    manifest.write(f"{split}\t{stat[1]}\t{len(data)}\t{title}\t{author}\t{book['link']}\n")
                    stat[0] += 1
                    stat[1] += len(data)
                    stat[2] += len(text)
    (out / "README.txt").write_text(
        "Mycel AI track, lesson 16, medium dataset\n\n"
        "Fiction from Standard Ebooks, via Daniel Otto's Standard Ebooks Text Dataset.\n"
        "The original texts are in the U.S. public domain. Standard Ebooks dedicates\n"
        "its contributions under CC0 1.0. See SOURCES.tsv for each book's attribution\n"
        "and byte range in its split. Metadata, contact-pattern paragraphs and Markdown\n"
        "formatting were removed. Whole authors are held out for validation.\n\n"
        "Source: https://huggingface.co/datasets/Nelathan/standardebooks/tree/a2bafeeff73d3ff553e29dffc54f07772472b409\n"
        "Rights: https://standardebooks.org/about/standard-ebooks-and-the-public-domain\n"
        "Course: https://ol1x.xyz/mycel/learn/ai/data/\n",
        encoding="utf8",
    )
    bundle = out / "mycel-ai-medium.tar.gz"
    with bundle.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as gz, (
        tarfile.open(fileobj=gz, mode="w|", format=tarfile.USTAR_FORMAT)
    ) as tar:
        for name in ("medium-train.txt", "medium-val.txt", "SOURCES.tsv", "README.txt"):
            info = tarfile.TarInfo(name)
            info.size = (out / name).stat().st_size
            with (out / name).open("rb") as file:
                tar.addfile(info, file)
    for split, (books, size, chars) in totals.items():
        print(f"{split}: {books} books, {size:,} bytes, {chars:,} characters")
    print(f"{bundle}: {bundle.stat().st_size:,} bytes")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
