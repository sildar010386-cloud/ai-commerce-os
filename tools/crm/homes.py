"""Tell the owner in the bot on the 1st and the 3rd who has not paid the rent (owner 2026-12-27).

Called by tools/threads/funnel.py (GitHub Actions, every 15 minutes). The CRM decides when a message is due and remembers what was sent.
The repository and its Actions logs are public: the text holds names and sums, so nothing of it (not even its length) is ever printed.
Never raises.
"""
import os, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, ROOT)
from tools.crm.client import post  # noqa: E402


def tell(text):
    return subprocess.run([sys.executable, os.path.join(ROOT, "tools", "telegram", "tg.py"), "send", text], capture_output=True).returncode == 0


def check(dry=False, ask=post, send=tell):
    try:
        r = ask("/api/hooks/homes-due", {})
        if not r or not r.get("text"):
            return
        if dry:
            print("Homes reminder: due (dry run, not sent)")
        elif send(r["text"]):
            ask("/api/hooks/homes-due", {"sent": r["day"]})
            print("Homes reminder: sent")
        else:
            print("Homes reminder: not sent, the next run tries again")
    except Exception as e:
        print(f"Homes reminder: check failed: {type(e).__name__}")


if __name__ == "__main__":
    check("--dry-run" in sys.argv)
