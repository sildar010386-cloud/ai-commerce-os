"""Publish an owner-approved Threads draft (content/threads/<code>/README.md) as a reply chain."""
import json, os, re, sys, time, urllib.error, urllib.parse, urllib.request

API = "https://graph.threads.net/v1.0"
TOKEN = os.environ["THREADS_ACCESS_TOKEN"]
RAW = "https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/{sha}/content/threads/{code}/{name}"


def call(method, path, **params):
    params["access_token"] = TOKEN
    data = urllib.parse.urlencode(params).encode()
    url = f"{API}/{path}"
    req = urllib.request.Request(url, data=data if method == "POST" else None, method=method)
    if method == "GET":
        req = urllib.request.Request(url + "?" + data.decode())
    try:
        return json.load(urllib.request.urlopen(req, timeout=60))
    except urllib.error.HTTPError as e:
        sys.exit(f"{method} {path}: {e.code} {e.read().decode()[:500]}")


def wait_ready(cid, tries=30):
    for _ in range(tries):
        st = call("GET", cid, fields="status,error_message")
        if st.get("status") == "FINISHED":
            return
        if st.get("status") == "ERROR":
            sys.exit(f"container {cid}: {st}")
        time.sleep(3)
    sys.exit(f"container {cid} not ready")


def publish_container(cid, tries=6):
    """threads_publish; retries only on subcode 4279009 «media cannot be found» - Threads returns it for a few
    seconds after FINISHED (T-374, 2026-12-23) and nothing is published in that case, so a retry is safe."""
    data = urllib.parse.urlencode({"creation_id": cid, "access_token": TOKEN}).encode()
    for i in range(tries):
        try:
            return json.load(urllib.request.urlopen(f"{API}/me/threads_publish", data=data, timeout=60))["id"]
        except urllib.error.HTTPError as e:
            body = e.read().decode()
            if "4279009" not in body or i == tries - 1:
                sys.exit(f"POST me/threads_publish: {e.code} {body[:500]}")
            print(f"container {cid} not visible yet, retry {i + 1}", flush=True)
            time.sleep(8)


def parse(readme):
    posts = []
    for m in re.finditer(r"^## Пост \d+ — (.+?)\n(.*?)(?=\n## |\Z)", open(readme).read(), re.S | re.M):
        images = re.findall(r"`([^`]+\.(?:jpg|mp4))`", m.group(1))
        posts.append((images, m.group(2).strip()))
    return posts


def topic_tag(readme):
    """Optional line «Метка темы: X» above the first post -> Threads topic_tag (1-50 chars, no "." or "&")."""
    m = re.search(r"^Метка темы: *(.+?) *$", open(readme).read().split("\n## Пост ")[0], re.M)
    tag = m.group(1) if m else ""
    return tag if 0 < len(tag) <= 50 and not re.search(r"[.&]", tag) else None


def main(code, sha, parent=None, start=1):
    """start/parent resume a chain: publish posts from number `start` as replies to `parent`."""
    posts = parse(f"content/threads/{code}/README.md")
    tag = topic_tag(f"content/threads/{code}/README.md")
    ids = [parent] if parent else []
    for images, text in posts[start - 1:]:
        urls = [RAW.format(sha=sha, code=code, name=n) for n in images]
        extra = {"reply_to_id": parent} if parent else {}
        if tag and not parent:  # owner 2026-12-23: every post carries one topic tag
            extra["topic_tag"] = tag
        if len(urls) > 1:
            kids = [call("POST", "me/threads", media_type="IMAGE", image_url=u, is_carousel_item="true")["id"] for u in urls]
            for k in kids:
                wait_ready(k)
            cid = call("POST", "me/threads", media_type="CAROUSEL", children=",".join(kids), text=text, **extra)["id"]
        elif urls and urls[0].endswith(".mp4"):  # one short video (viral Threads format 2026-10-14: joke + product in action)
            cid = call("POST", "me/threads", media_type="VIDEO", video_url=urls[0], text=text, **extra)["id"]
        elif urls:
            cid = call("POST", "me/threads", media_type="IMAGE", image_url=urls[0], text=text, **extra)["id"]
        else:
            cid = call("POST", "me/threads", media_type="TEXT", text=text, **extra)["id"]
        wait_ready(cid, 100 if urls and urls[0].endswith(".mp4") else 30)
        new_id = publish_container(cid)
        if parent:  # every post after the first must be a reply to the previous one
            chk = call("GET", new_id, fields="is_reply,replied_to")
            if not chk.get("is_reply") or chk.get("replied_to", {}).get("id") != parent:
                sys.exit(f"post {new_id} is not a reply to {parent}: {chk}. Stopped; fix before continuing.")
        parent = new_id
        ids.append(parent)
        # Save progress after every post: if a later post fails, published.json shows exactly where to resume
        # (2026-10-01: T-09 post 2 went out, post 3 failed, and the chain was resumed from the wrong post).
        json.dump({"code": code, "ids": ids, "complete": False}, open(f"content/threads/{code}/published.json", "w"),
                  ensure_ascii=False, indent=1)
        print("published", parent, text.splitlines()[0][:50], flush=True)
        time.sleep(5)
    link = call("GET", ids[0], fields="permalink").get("permalink")
    json.dump({"code": code, "ids": ids, "complete": True, "permalink": link, "published_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
              open(f"content/threads/{code}/published.json", "w"), ensure_ascii=False, indent=1)
    print("permalink", link)


if __name__ == "__main__":
    # publish_thread.py CODE SHA [PARENT_ID START_NUMBER]
    a = sys.argv[1:]
    main(a[0], a[1], a[2] if len(a) > 2 else None, int(a[3]) if len(a) > 3 else 1)
