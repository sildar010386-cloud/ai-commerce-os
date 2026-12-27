"""Warn the owner in the bot when the CRM has used 70 % of a daily limit of the free Cloudflare plan (owner 2026-12-27).

Called by tools/threads/funnel.py (GitHub Actions, every 15 minutes). One message per limit per day: the CRM remembers what was sent.
Never raises.
"""
import os, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, ROOT)
from tools.crm.client import post  # noqa: E402

NAMES = {"reads": "чтение базы", "writes": "запись в базу", "requests": "обращения к CRM"}


def tell(text):
    return subprocess.run([sys.executable, os.path.join(ROOT, "tools", "telegram", "tg.py"), "send", text]).returncode == 0


def check(dry=False, ask=post, send=tell):
    try:
        r = ask("/api/hooks/limits", {})
        if not r:
            return
        print("CRM limits today: " + ", ".join(f"{k} {r['pct'][k]}%" for k in NAMES))
        due = r.get("alert") or []
        if not due or dry:
            return
        text = ("⚠️ CRM: дневной лимит почти израсходован.\n" + "\n".join(f"• {NAMES[k]}: {r['pct'][k]} %" for k in due) +
                "\n\nПри 100 % в CRM нельзя будет войти, и новые сообщения не появятся до 05:00 (Алматы), когда лимит обновится."
                "\nЧто сделать: закройте лишние вкладки CRM и напишите Арману.")
        if send(text):
            ask("/api/hooks/limits", {"sent": due})
    except Exception as e:
        print(f"CRM limits: check failed: {type(e).__name__}")


if __name__ == "__main__":
    check("--dry-run" in sys.argv)
