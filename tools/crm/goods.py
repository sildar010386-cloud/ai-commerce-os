"""Evening report per product in the owner's bot (owner 2027-01-02): enquiries, orders, parcels, ads, profit, advice.

Called by tools/threads/funnel.py (GitHub Actions, every 15 minutes). The CRM decides when it is due (from 22:00 Almaty, once a day),
builds the text (crm/cf/src/report.js) and remembers what was sent. The repository and its Actions logs are public: the text holds sales
and profit, so nothing of it is ever printed. Never raises.
"""
import os, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
sys.path.insert(0, ROOT)
from tools.crm.client import post  # noqa: E402


def tell(text):
    return subprocess.run([sys.executable, os.path.join(ROOT, "tools", "telegram", "tg.py"), "send", text], capture_output=True).returncode == 0


def check(dry=False, ask=post, send=tell):
    try:
        r = ask("/api/hooks/goods-report", {})
        if not r or not r.get("text"):
            return
        if dry:
            print("Goods report: due (dry run, not sent)")
        elif send(r["text"]):
            ask("/api/hooks/goods-report", {"sent": r["day"]})
            print("Goods report: sent")
        else:
            print("Goods report: not sent, the next run tries again")
    except Exception as e:
        print(f"Goods report: check failed: {type(e).__name__}")


if __name__ == "__main__":
    check("--dry-run" in sys.argv)
