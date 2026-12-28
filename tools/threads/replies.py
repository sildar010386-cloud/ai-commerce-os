"""Threads comments: list unanswered comments on our posts and reply to them as @bikas.home.

  python3 tools/threads/replies.py list [N_POSTS]     unanswered comments from others (JSON lines)
  python3 tools/threads/replies.py reply ID "text"    publish a reply to comment ID, log it

Owner decision 2026-10-12: Claude answers every comment himself, without asking first, at every check.
Replies are logged to content/comments/threads.jsonl.
"""
import json, os, re, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from publish_thread import call, publish_container, wait_ready  # noqa: E402

ME = "ildar.s6"  # owner renamed the account 2026-11-28
LOG = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "content", "comments", "threads.jsonl")


def unanswered(n=30):
    out = []
    for p in call("GET", "me/threads", fields="id,text,permalink,timestamp", limit=n).get("data", []):
        conv = call("GET", f"{p['id']}/conversation", fields="id,text,username,timestamp,replied_to").get("data", [])
        by_id = {c["id"]: c for c in conv}
        answered = {c.get("replied_to", {}).get("id") for c in conv if c.get("username") == ME}
        for c in conv:
            if c.get("username") != ME and c["id"] not in answered:
                out.append({"id": c["id"], "user": c.get("username"), "text": c.get("text", ""), "at": c["timestamp"],
                            "post": (p.get("text") or " ").splitlines()[0][:80], "permalink": p.get("permalink"),
                            "context": context(p.get("text") or "", c, by_id),
                            # selling.py: the post itself sends people to WhatsApp / this person already got the link here
                            "selling": bool(re.search(r"whatsapp|ватсап|вотсап", p.get("text") or "", re.I)), "linked": linked(c, conv, by_id)})
    return out


def linked(c, conv, by_id):
    """True if we already gave this person the WhatsApp link under this post."""
    return any(x.get("username") == ME and "wa.me/" in (x.get("text") or "")
               and by_id.get((x.get("replied_to") or {}).get("id"), {}).get("username") == c.get("username") for x in conv)


def context(post, c, by_id):
    """What the reply model must see (owner 2026-12-26: with the first line alone it missed the joke and answered like a
    robot): the whole post and the talk that led to this comment, oldest first. The CRM accepts at most 1000 characters."""
    talk, cur = [], by_id.get((c.get("replied_to") or {}).get("id"))
    while cur and len(talk) < 4:
        talk.append(("ты: " if cur.get("username") == ME else "человек: ") + " ".join((cur.get("text") or "").split())[:120])
        cur = by_id.get((cur.get("replied_to") or {}).get("id"))
    tail = "\nРазговор под постом:\n" + "\n".join(reversed(talk)) if talk else ""
    return post.strip()[:950 - len(tail)] + tail


def reply(cid, text):
    container = call("POST", "me/threads", media_type="TEXT", text=text, reply_to_id=cid)["id"]
    wait_ready(container)
    time.sleep(5)  # publishing right after FINISHED sometimes returns "Media Not Found" (2026-10-12)
    new_id = publish_container(container)
    link = call("GET", new_id, fields="permalink").get("permalink")
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "a") as f:
        f.write(json.dumps({"at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "to": cid, "id": new_id,
                            "text": text, "permalink": link}, ensure_ascii=False) + "\n")
    print("replied", new_id, link)


if __name__ == "__main__":
    if sys.argv[1] == "list":
        for c in unanswered(int(sys.argv[2]) if len(sys.argv) > 2 else 30):
            print(json.dumps(c, ensure_ascii=False))
    else:
        reply(sys.argv[2], sys.argv[3])
