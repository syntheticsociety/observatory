"""Build a file that links IPUMS location numbers to region names."""

import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PDF = ROOT / "resources" / "geolevel1.pdf"
OUT = ROOT / "resources" / "geolev1_labels.json"

ROW = re.compile(r"^(?P<names>.+?)\s{2,}(?P<code>\d{4,9})\s*$")


def extract_text(pdf: Path) -> str:
    return subprocess.run(
        ["pdftotext", "-layout", str(pdf), "-"],
        check=True,
        capture_output=True,
        text=True,
    ).stdout


def parse(text: str) -> dict[str, str]:
    labels: dict[str, str] = {}
    for page in text.split("\f"):
        rows = [row for line in page.splitlines() if (row := ROW.match(line))]
        if not rows:
            continue
        starts = [gap.end() for row in rows if (gap := re.search(r" {2,}", row["names"]))]
        if not starts:
            raise ValueError(f"Cannot locate region column for GEOLEV1 {rows[0]['code']}")
        start = min(starts)
        for row in rows:
            label = row["names"][start:].strip()
            if not label:
                raise ValueError(f"Empty label for GEOLEV1 {row['code']}")
            labels[row["code"]] = "Unknown" if label.lower() in {"not identified", "niu"} else label
    return labels


def main() -> None:
    if not PDF.exists():
        print(f"ERROR: {PDF} not found", file=sys.stderr)
        raise SystemExit(2)
    labels = parse(extract_text(PDF))
    OUT.write_text(json.dumps(labels, ensure_ascii=False, indent=2))
    print(f"wrote {len(labels)} GEOLEV1 labels → {OUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
