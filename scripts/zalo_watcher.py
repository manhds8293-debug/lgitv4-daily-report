#!/usr/bin/env python3
"""Automated Zalo Web watcher for LGITV4-TT CHUNG (LG-CM-ZEIT-SUB).

Uses Playwright with a persistent browser profile so you only scan the Zalo QR
code once in a visible window. Subsequent runs reuse that session to read the
group's messages, parse contractor reports, update data/reports.json &
data/summary.csv, and optionally commit & push to Git.

Setup:
  pip install playwright
  playwright install chromium
  python scripts/zalo_watcher.py --login

Daily sync (one-shot):
  python scripts/zalo_watcher.py --once --push --headless

Continuous watch (every 5 min):
  python scripts/zalo_watcher.py --watch --interval 300 --push --headless
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

import update_report as parser_mod  # noqa: E402

PROFILE_DIR = ROOT / ".zalo-profile"
INBOX_DIR = ROOT / "inbox"
DEFAULT_GROUP = "LGITV4-TT CHUNG (LG-CM-ZEIT-SUB)"
ZALO_URL = "https://chat.zalo.me/"


def extract_messages_from_page(page) -> list[str]:
    """Read message bubble texts from the currently open Zalo Web chat."""
    js = r"""
    () => {
      const selectors = [
        '[id^="bb_msg_id_"]',
        '[data-id*="msg"]',
        '.msg-item',
        '.chat-message',
        '.card--text'
      ];
      let nodes = [];
      for (const sel of selectors) {
        const found = document.querySelectorAll(sel);
        if (found && found.length >= 2) {
          nodes = Array.from(found);
          break;
        }
      }
      if (nodes.length > 0) {
        return nodes
          .map(n => (n.innerText || '').trim())
          .filter(t => t.length >= 20);
      }
      // Fallback: grab the main message scroll pane text
      const main = document.querySelector('#messageViewScroll, #messageViewContainer, [class*="message-view"]');
      if (main && main.innerText) {
        return [main.innerText.trim()];
      }
      return [];
    }
    """
    return page.evaluate(js) or []


def open_target_group(page, group_name: str, timeout_ms: int = 30000) -> bool:
    """Find and open the target group conversation in Zalo Web."""
    short_key = group_name.split("(")[0].strip()

    # Wait until chat list or search box is rendered (logged in)
    page.wait_for_selector(
        'input#contact-search-input, input[placeholder*="Tìm kiếm"], #conversationListId, .conv-item',
        timeout=timeout_ms,
    )

    # Try clicking directly if visible in sidebar
    for candidate in (group_name, short_key):
        loc = page.locator(f"text={candidate}").first
        try:
            if loc.is_visible(timeout=2500):
                loc.click()
                page.wait_for_timeout(1500)
                return True
        except Exception:
            pass

    # Fallback: use the search bar
    search = page.locator('input#contact-search-input, input[placeholder*="Tìm kiếm"]').first
    search.click()
    search.fill("")
    search.fill(short_key)
    page.wait_for_timeout(1800)

    loc = page.locator(f"text={short_key}").first
    if loc.is_visible(timeout=5000):
        loc.click()
        page.wait_for_timeout(1500)
        return True

    return False


def scroll_to_bottom_and_load(page) -> None:
    """Ensure latest messages in the active chat are loaded into DOM."""
    page.evaluate(
        """() => {
            const scroller = document.querySelector('#messageViewScroll, [class*="message-view"] .scroll-view, [id*="messageView"]');
            if (scroller) scroller.scrollTop = scroller.scrollHeight;
        }"""
    )
    page.wait_for_timeout(1500)


def sync_once(page, group_name: str, push: bool, fallback_date: str) -> int:
    if not open_target_group(page, group_name):
        print(f"[WARN] Group not found in Zalo Web: {group_name}", file=sys.stderr)
        return 0

    scroll_to_bottom_and_load(page)
    bubbles = extract_messages_from_page(page)
    if not bubbles:
        print("[INFO] No message bubbles extracted.")
        return 0

    raw_blob = "\n---\n".join(bubbles)
    INBOX_DIR.mkdir(parents=True, exist_ok=True)
    raw_file = INBOX_DIR / f"{fallback_date}_zalo_raw.txt"
    raw_file.write_text(raw_blob, encoding="utf-8")

    # Parse every bubble individually first, then fallback to batch split
    parsed_reports: list[dict] = []
    for b in bubbles:
        parsed_reports.extend(parser_mod.parse_batch(b, fallback_date))

    # Keep only meaningful contractor reports (must have contractor name & manpower/tasks)
    valid = [
        r
        for r in parsed_reports
        if r["contractor"] != "UNKNOWN"
        and (r["manpower"].get("total", 0) > 0 or len(r.get("tasks", [])) > 0)
    ]

    if not valid:
        print(f"[INFO] Read {len(bubbles)} bubble(s), 0 matched contractor report format.")
        return 0

    store = parser_mod.load_store()
    before_json = json.dumps(store.get("reports", []), ensure_ascii=False, sort_keys=True)
    parser_mod.merge_reports(store, valid)
    after_json = json.dumps(
        sorted(store.get("reports", []), key=lambda r: (r["date"], r["contractor"])),
        ensure_ascii=False,
        sort_keys=True,
    )

    if before_json == after_json:
        print(f"[OK] {len(valid)} report(s) seen, no changes.")
        return 0

    parser_mod.save_store(store)
    names = ", ".join(sorted({f"{r['contractor']}({r['manpower']['total']})" for r in valid}))
    print(f"[UPDATED] {len(valid)} report(s): {names}")

    if push:
        subprocess.run(
            ["git", "add", "data/reports.json", "data/summary.csv"],
            cwd=ROOT,
            check=True,
        )
        diff = subprocess.run(["git", "diff", "--cached", "--quiet"], cwd=ROOT)
        if diff.returncode != 0:
            msg = f"chore: auto-sync Zalo ({fallback_date}) [{names}]"
            subprocess.run(["git", "commit", "-m", msg], cwd=ROOT, check=True)
            subprocess.run(["git", "push"], cwd=ROOT, check=True)
            print("[GIT] Committed & pushed.")
        else:
            print("[GIT] Nothing staged to commit.")

    return len(valid)


def run_browser(args: argparse.Namespace) -> int:
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print(
            "Missing playwright. Install with:\n"
            "  pip install playwright\n"
            "  playwright install chromium",
            file=sys.stderr,
        )
        return 2

    PROFILE_DIR.mkdir(parents=True, exist_ok=True)
    headless = bool(args.headless and not args.login)

    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            user_data_dir=str(PROFILE_DIR),
            headless=headless,
            viewport={"width": 1366, "height": 900},
            locale="vi-VN",
        )
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        page.goto(ZALO_URL, wait_until="domcontentloaded", timeout=45000)

        if args.login:
            print(
                "\n[LOGIN] Scan the Zalo QR code in the browser window.\n"
                "Once your chat list loads, press Enter here to save session & close."
            )
            input()
            ctx.close()
            print(f"[OK] Session saved to {PROFILE_DIR}")
            return 0

        try:
            if args.watch:
                print(
                    f"[WATCH] Polling '{args.group}' every {args.interval}s "
                    f"(push={args.push}, headless={headless}). Ctrl+C to stop."
                )
                while True:
                    today = datetime.now().strftime("%Y-%m-%d")
                    try:
                        sync_once(page, args.group, args.push, today)
                    except Exception as exc:
                        print(f"[ERR] {exc}", file=sys.stderr)
                    time.sleep(args.interval)
            else:
                today = args.date or datetime.now().strftime("%Y-%m-%d")
                sync_once(page, args.group, args.push, today)
        finally:
            ctx.close()

    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Auto-read Zalo Web group & update daily reports")
    ap.add_argument("--login", action="store_true", help="Open visible browser to scan Zalo QR once")
    ap.add_argument("--once", action="store_true", help="Sync once and exit")
    ap.add_argument("--watch", action="store_true", help="Continuously poll Zalo group")
    ap.add_argument("--interval", type=int, default=300, help="Poll interval in seconds (default 300)")
    ap.add_argument("--group", default=DEFAULT_GROUP, help="Exact or partial Zalo group name")
    ap.add_argument("--date", default="", help="Fallback YYYY-MM-DD (default today)")
    ap.add_argument("--headless", action="store_true", help="Run browser headless (after --login)")
    ap.add_argument("--push", action="store_true", help="git commit & push when data changes")
    args = ap.parse_args()

    if not (args.login or args.once or args.watch):
        ap.print_help()
        return 1
    return run_browser(args)


if __name__ == "__main__":
    raise SystemExit(main())
