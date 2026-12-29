#!/usr/bin/env python3
"""Parse raw Zalo daily contractor reports into data/reports.json & data/summary.csv.

Zero external dependencies (Python 3.10+ stdlib only).

Usage:
  python scripts/update_report.py --file inbox/2026-12-30.txt
  python scripts/update_report.py --inbox
  python scripts/update_report.py --text "..." --date 2026-12-30 --push
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import subprocess
import sys
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_JSON = ROOT / "data" / "reports.json"
SUMMARY_CSV = ROOT / "data" / "summary.csv"
INBOX_DIR = ROOT / "inbox"


def normalize_ws(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").replace("\u00a0", " ")


def parse_date(text: str) -> str | None:
    m = re.search(r"(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일?", text)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.search(r"\b(20\d{2})[/\-.](\d{1,2})[/\-.](\d{1,2})\b", text)
    if m:
        return f"{m.group(1)}-{int(m.group(2)):02d}-{int(m.group(3)):02d}"
    m = re.search(r"\b(\d{1,2})[/\-.](\d{1,2})[/\-.](20\d{2})\b", text)
    if m:
        return f"{m.group(3)}-{int(m.group(2)):02d}-{int(m.group(1)):02d}"
    return None


def parse_time(text: str) -> str:
    m = re.search(r"(?:^|\n)\s*([01]?\d|2[0-3]):([0-5]\d)\s*(?:$|\n)", text)
    return f"{int(m.group(1)):02d}:{m.group(2)}" if m else ""


def parse_contractor(lines: list[str]) -> str:
    patterns = [
        re.compile(
            r"(?:công\s*ty|cong\s*ty|company|nhà\s*thầu|nha\s*thau|contractor|sub(?:con)?|업체)\s*[:\-]\s*(.+)",
            re.I,
        ),
        re.compile(
            r"(?:báo\s*cáo\s*(?:quân\s*số|nhân\s*lực|công\s*việc)|daily\s*report|manpower\s*report)\s*[:\-]?\s*([A-Za-z0-9][A-Za-z0-9\s&._\-]{1,40})",
            re.I,
        ),
    ]
    for line in lines[:8]:
        cleaned = re.sub(r"^\*+\s*", "", line).strip()
        for pat in patterns:
            m = pat.search(cleaned)
            if m:
                name = m.group(1)
                name = re.sub(r"\bngày\b.*$", "", name, flags=re.I)
                name = re.sub(r"\b\d{1,2}[/\-.]\d{1,2}[/\-.]20\d{2}\b.*$", "", name)
                name = re.sub(r"[(\[{].*$", "", name).strip()
                if len(name) >= 2 and not re.match(
                    r"^(quân số|nhân lực|công việc|job|total|worker)", name, re.I
                ):
                    return name
    return "UNKNOWN"


def extract_int(line: str) -> int | None:
    m = re.search(r":\s*(\d+)", line) or re.search(
        r"(\d+)\s*(?:người|person|pax|명)?\s*$", line, re.I
    )
    return int(m.group(1)) if m else None


def parse_manpower(lines: list[str]) -> dict[str, int]:
    mp = {
        "total": 0,
        "korean": 0,
        "manager": 0,
        "safety": 0,
        "worker": 0,
        "signal": 0,
        "other": 0,
    }
    has_total = False

    for line in lines:
        raw = re.sub(r"^[\*\-\+•]\s*", "", line).strip()
        if not raw or len(raw) > 60:
            continue
        if re.match(r"^(?:total|tổng|tong|sum|총\s*인원|합계)\b", raw, re.I):
            v = extract_int(raw)
            if v is not None:
                mp["total"] = v
                has_total = True
        elif re.match(r"^(?:korean|kr|hàn\s*quốc|han\s*quoc|한국|한국인)\b", raw, re.I):
            v = extract_int(raw)
            if v is not None:
                mp["korean"] = v
        elif re.match(
            r"^(?:managers?|quản\s*lý|quan\s*ly|kỹ\s*sư|ky\s*su|engineer|staff|관리|관리자|엔지니어)\b",
            raw,
            re.I,
        ):
            v = extract_int(raw)
            if v is not None:
                mp["manager"] = v
        elif re.match(r"^(?:safety|an\s*toàn|an\s*toan|hse|안전)\b", raw, re.I):
            v = extract_int(raw)
            if v is not None:
                mp["safety"] = v
        elif re.match(
            r"^(?:workers?|công\s*nhân|cong\s*nhan|nhân\s*công|nhan\s*cong|labor|작업자|근로자)\b",
            raw,
            re.I,
        ):
            v = extract_int(raw)
            if v is not None:
                mp["worker"] = v
        elif re.match(r"^(?:signals?|xi\s*nhan|cảnh\s*giới|canh\s*gioi|flagman|신호수)\b", raw, re.I):
            v = extract_int(raw)
            if v is not None:
                mp["signal"] = v
        elif re.match(r"^(?:others?|khác|khac|driver|lái\s*xe|operator|vận\s*hành)\b", raw, re.I):
            v = extract_int(raw)
            if v is not None:
                mp["other"] += v

    parts = mp["korean"] + mp["manager"] + mp["safety"] + mp["worker"] + mp["signal"] + mp["other"]
    if not has_total or mp["total"] == 0:
        mp["total"] = parts
    return mp


def extract_inline_zone(line: str) -> str | None:
    prefix = re.match(
        r"^(?:[\+\-\*•]\s*)?((?:[1-9]F|RF|B[1-9]|WWT|UT|CUB|FAB)(?:\s*(?:tòa|toa|/)\s*[A-Za-z0-9]+)?)",
        line,
        re.I,
    )
    axis = re.search(
        r"\b[XY]\d+(?:\s*[-–~]\s*[XY]?\d+)?(?:\s*/\s*[XY]\d+(?:\s*[-–~]\s*[XY]?\d+)?)+",
        line,
        re.I,
    )
    if prefix and axis:
        return f"{prefix.group(1).strip()} ({re.sub(r'\\s+', '', axis.group(0))})"
    if prefix:
        return prefix.group(1).strip()
    if axis:
        return re.sub(r"\s+", "", axis.group(0))
    return None


def parse_zones_and_tasks(lines: list[str]) -> tuple[list[str], list[str]]:
    zones: list[str] = []
    tasks: list[str] = []
    mode = "none"

    for raw in lines:
        line = raw.strip()
        if not line:
            continue
        if re.match(r"^(?:[01]?\d|2[0-3]):[0-5]\d$", line):
            continue
        if re.match(r"^(?:hôm nay|today|yesterday|hôm qua)$", line, re.I):
            continue

        mz = re.match(
            r"^(?:khu\s*vực(?:\s*làm\s*việc)?|khu\s*vuc|vị\s*trí|vi\s*tri|area|location|zone|작업\s*구역|위치)\s*[:\-]?\s*(.*)$",
            line,
            re.I,
        )
        if mz:
            mode = "zone"
            if mz.group(1).strip():
                zones.append(mz.group(1).strip())
            continue

        mt = re.match(
            r"^(?:công\s*việc(?:\s*chi\s*tiết)?|cong\s*viec|nội\s*dung(?:\s*công\s*việc)?|noi\s*dung|jobs?|work\s*(?:scope|content|list)?|tasks?|scope|작업\s*내용|금일\s*작업)\b\s*[:\-]?\s*(.*)$",
            line,
            re.I,
        )
        if mt:
            mode = "task"
            if mt.group(1).strip():
                tasks.append(mt.group(1).strip())
            continue

        cleaned = re.sub(r"^[\*\-\+•]\s*", "", line).strip()
        if mode == "zone":
            zones.append(cleaned)
        elif mode == "task":
            if not re.match(r"^[\*\-\+•]", line) and "." in cleaned and not tasks:
                parts = re.split(
                    r"\s*(?:,\s*(?=lắp|thi công|đục|kéo|hàn|đổ|xây|sơn|kiểm|vệ sinh)|\.+)\s*",
                    cleaned,
                    flags=re.I,
                )
                for p in parts:
                    p = p.rstrip(".").strip()
                    if p:
                        tasks.append(p[0].upper() + p[1:])
            else:
                tasks.append(cleaned)
            z = extract_inline_zone(cleaned)
            if z and z not in zones:
                zones.append(z)
    return zones, tasks


def make_id(date: str, contractor: str) -> str:
    norm = unicodedata.normalize("NFD", contractor or "UNKNOWN")
    ascii_only = "".join(ch for ch in norm if unicodedata.category(ch) != "Mn")
    slug = re.sub(r"[^A-Z0-9]+", "_", ascii_only.upper()).strip("_")
    return f"{date}__{slug or 'UNKNOWN'}"


def split_messages(blob: str) -> list[str]:
    text = normalize_ws(blob).strip()
    if not text:
        return []
    if re.search(r"\n\s*[\-=]{3,}\s*\n", text):
        return [c.strip() for c in re.split(r"\n\s*[\-=]{3,}\s*\n", text) if c.strip()]

    lines = text.split("\n")
    chunks: list[str] = []
    current: list[str] = []

    def is_new_header(line: str, next_line: str) -> bool:
        t = line.strip()
        if not t:
            return False
        if re.match(r"^(?:báo\s*cáo\s*(?:quân\s*số|nhân\s*lực|công\s*việc)|daily\s*report)", t, re.I):
            return True
        if re.match(r"^20\d{2}\s*년\s*\d{1,2}\s*월\s*\d{1,2}", t):
            return True
        if re.match(r"^(?:công\s*ty|cong\s*ty|company|nhà\s*thầu|contractor)\s*[:\-]", t, re.I):
            prev = current[-1].strip() if current else ""
            if prev and parse_date(prev) and len(current) <= 2:
                return False
            return True
        if parse_date(t) and re.match(
            r"^(?:công\s*ty|company|nhà\s*thầu|contractor|\*?\s*total)", next_line.strip(), re.I
        ):
            return True
        return False

    for i, line in enumerate(lines):
        nxt = lines[i + 1] if i + 1 < len(lines) else ""
        if len(current) >= 4 and is_new_header(line, nxt):
            chunks.append("\n".join(current).strip())
            current = [line]
        else:
            current.append(line)
    if current:
        chunks.append("\n".join(current).strip())
    return [c for c in chunks if c]


def parse_batch(blob: str, fallback_date: str) -> list[dict]:
    results = []
    for chunk in split_messages(blob):
        lines = [l.strip() for l in normalize_ws(chunk).split("\n")]
        date = parse_date(chunk) or fallback_date
        contractor = parse_contractor(lines)
        mp = parse_manpower(lines)
        zones, tasks = parse_zones_and_tasks(lines)
        if contractor == "UNKNOWN" and mp["total"] == 0 and not tasks:
            continue
        results.append(
            {
                "id": make_id(date, contractor),
                "date": date,
                "contractor": contractor,
                "reportedAt": parse_time(chunk),
                "source": "Zalo",
                "manpower": mp,
                "zones": zones,
                "tasks": tasks,
                "raw": chunk,
            }
        )
    return results


def load_store() -> dict:
    if DATA_JSON.exists():
        return json.loads(DATA_JSON.read_text(encoding="utf-8"))
    return {
        "project": "LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)",
        "updatedAt": "",
        "reports": [],
    }


def save_store(store: dict) -> None:
    DATA_JSON.parent.mkdir(parents=True, exist_ok=True)
    store["updatedAt"] = datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")
    store["reports"].sort(key=lambda r: (r["date"], r["contractor"]))
    DATA_JSON.write_text(
        json.dumps(store, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    with SUMMARY_CSV.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(
            [
                "Ngay",
                "NhaThau",
                "GioBao",
                "Total",
                "Korean",
                "Manager",
                "Safety",
                "Worker",
                "Signal",
                "KhuVuc",
                "CongViec",
            ]
        )
        for r in store["reports"]:
            mp = r.get("manpower", {})
            w.writerow(
                [
                    r["date"],
                    r["contractor"],
                    r.get("reportedAt", ""),
                    mp.get("total", 0),
                    mp.get("korean", 0),
                    mp.get("manager", 0),
                    mp.get("safety", 0),
                    mp.get("worker", 0),
                    mp.get("signal", 0),
                    " | ".join(r.get("zones", [])),
                    " | ".join(r.get("tasks", [])),
                ]
            )


def merge_reports(store: dict, incoming: list[dict]) -> int:
    by_id = {r["id"]: r for r in store.get("reports", [])}
    for r in incoming:
        by_id[r["id"]] = r
    store["reports"] = list(by_id.values())
    return len(incoming)


def main() -> int:
    ap = argparse.ArgumentParser(description="Parse Zalo daily reports into JSON/CSV")
    ap.add_argument("--file", help="Path to raw Zalo text file")
    ap.add_argument("--text", help="Raw Zalo message text")
    ap.add_argument("--inbox", action="store_true", help="Process all .txt files in inbox/")
    ap.add_argument("--date", default=datetime.now().strftime("%Y-%m-%d"), help="Fallback YYYY-MM-DD")
    ap.add_argument("--push", action="store_true", help="git add, commit, and push after updating")
    args = ap.parse_args()

    store = load_store()
    total_added = 0

    if args.file:
        p = Path(args.file)
        if not p.exists():
            print(f"File not found: {p}", file=sys.stderr)
            return 1
        fb = parse_date(p.stem) or args.date
        items = parse_batch(p.read_text(encoding="utf-8"), fb)
        total_added += merge_reports(store, items)
        print(f"Parsed {len(items)} report(s) from {p}")

    if args.text:
        items = parse_batch(args.text, args.date)
        total_added += merge_reports(store, items)
        print(f"Parsed {len(items)} report(s) from --text")

    if args.inbox and INBOX_DIR.exists():
        for p in sorted(INBOX_DIR.glob("*.txt")):
            fb = parse_date(p.stem) or args.date
            items = parse_batch(p.read_text(encoding="utf-8"), fb)
            total_added += merge_reports(store, items)
            print(f"Parsed {len(items)} report(s) from {p.name}")

    if not (args.file or args.text or args.inbox):
        save_store(store)
        print("Rebuilt summary.csv from existing reports.json")
        return 0

    save_store(store)
    print(f"Updated {DATA_JSON} & {SUMMARY_CSV} (+{total_added} parsed, {len(store['reports'])} total).")

    if args.push:
        subprocess.run(["git", "add", "data/reports.json", "data/summary.csv"], cwd=ROOT, check=True)
        diff = subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT)
        if diff.returncode != 0:
            msg = f"chore: auto-update daily reports ({args.date})"
            subprocess.run(["git", "commit", "-m", msg], cwd=ROOT, check=True)
            subprocess.run(["git", "push"], cwd=ROOT, check=True)
            print("Committed and pushed to Git.")
        else:
            print("No changes to commit.")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
