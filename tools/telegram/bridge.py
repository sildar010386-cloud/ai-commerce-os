"""Telegram -> private GitHub release bridge for big raw videos (runs on GitHub Actions).

The cloud Bot API cannot download files > 20 MB. MTProto (Telethon, logged in AS THE BOT) can. This script
fetches one message from the bot's private chat with the owner, downloads its document/video at original
quality and uploads it as an asset of a release in the PRIVATE repo sildar010386-cloud/bikas-music.
Nothing is written to the public repo, to workflow artifacts or to logs (only ids, names, sizes, URLs).

env: TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, TG_API_ID, TG_API_HASH, BIKAS_MUSIC_TOKEN (PAT, contents:write on
bikas-music), MESSAGE_ID (optional), TAG (default "inbox").
  bridge.py --dry-run   only print which message would be fetched (Bot API getUpdates; needs only
                        TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID)

Without MESSAGE_ID the newest message with a document/video from the owner chat is taken from getUpdates
(no offset, so updates are not consumed for other tools; Telegram keeps them ~24 h).
"""
import asyncio, datetime, mimetypes, os, re, sys, tempfile, time

import requests

REPO = "sildar010386-cloud/bikas-music"
API = "https://api.github.com"
UPLOADS = "https://uploads.github.com"


def die(msg):
    msg = str(msg)
    for k in ("TELEGRAM_BOT_TOKEN", "TG_API_HASH", "BIKAS_MUSIC_TOKEN"):
        if os.environ.get(k):
            msg = msg.replace(os.environ[k], "***")
    print(f"ERROR: {msg}", file=sys.stderr)
    sys.exit(1)


def env(name, required=True, default=None):
    v = os.environ.get(name, default)
    if required and not v:
        die(f"env {name} is not set")
    return v


def find_latest_media_message(token, chat_id):
    """Newest message from the owner chat with a document/video, via Bot API getUpdates (no offset)."""
    r = requests.get(f"https://api.telegram.org/bot{token}/getUpdates", params={"timeout": 0}, timeout=30)
    data = r.json()
    if not data.get("ok"):
        die(f"getUpdates failed: {data.get('description')}")
    best = None
    for u in data["result"]:
        m = u.get("message")
        if not m or str(m.get("chat", {}).get("id")) != str(chat_id):
            continue
        media = m.get("document") or m.get("video") or m.get("video_note")
        if not media:
            continue
        if best is None or m["message_id"] > best[0]["message_id"]:
            best = (m, media)
    if not best:
        die("no message with a document/video from the owner chat in getUpdates; pass MESSAGE_ID")
    return best


def describe(m, media):
    name = media.get("file_name") or f"video_{m['message_id']}.mp4"
    kind = "document" if m.get("document") else "video"
    return m["message_id"], kind, name, (media.get("file_size") or 0) / 1e6


def safe_name(name):
    name = os.path.basename(name or "file")
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._") or "file"
    return name[:120]


def gh(token):
    s = requests.Session()
    s.headers.update({"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                      "X-GitHub-Api-Version": "2022-11-28"})
    return s


def get_or_create_release(s, tag):
    r = s.get(f"{API}/repos/{REPO}/releases/tags/{tag}", timeout=30)
    if r.status_code == 200:
        return r.json()
    if r.status_code != 404:
        die(f"GitHub release lookup failed: HTTP {r.status_code}")
    r = s.post(f"{API}/repos/{REPO}/releases", timeout=30, json={
        "tag_name": tag, "name": "Inbox: raw from Telegram", "draft": False, "prerelease": False,
        "body": "Raw files received from Telegram (private)."})
    if r.status_code not in (200, 201):
        die(f"cannot create release {tag}: HTTP {r.status_code}")
    return r.json()


class Progress:
    def __init__(self):
        self.step = -1

    def __call__(self, done, total):
        if not total:
            return
        pct = int(done * 100 / total) // 10 * 10
        if pct > self.step:
            self.step = pct
            print(f"download {pct}%  {done / 1e6:.1f}/{total / 1e6:.1f} MB", flush=True)


async def fetch(client, chat_id, msg_id, dest_dir):
    # Entity-less lookup: a bot cannot resolve a user by bare id, but GetMessages by id works for its own
    # private-chat message box; the owner chat is verified afterwards.
    msg = await client.get_messages(None, ids=msg_id)
    if not msg:
        msg = await client.get_messages(int(chat_id), ids=msg_id)
    if not msg:
        die(f"message {msg_id} not found")
    peer = getattr(msg.peer_id, "user_id", None)
    if peer is not None and str(peer) != str(chat_id):
        die(f"message {msg_id} is not from the owner chat")
    if not msg.media or not (msg.document or msg.video):
        die(f"message {msg_id} has no document/video")
    path = await client.download_media(msg, file=dest_dir + os.sep, progress_callback=Progress())
    if not path or not os.path.exists(path):
        die("download failed")
    orig = None
    if msg.file and msg.file.name:
        orig = msg.file.name
    return msg, path, orig or os.path.basename(path)


def upload(s, release, path, name, mime):
    for a in release.get("assets", []):
        if a["name"] == name:
            print("already there")
            print(a["browser_download_url"])
            return
    size = os.path.getsize(path)
    url = f"{UPLOADS}/repos/{REPO}/releases/{release['id']}/assets"
    with open(path, "rb") as f:
        r = s.post(url, params={"name": name}, data=f, timeout=3600,
                   headers={"Content-Type": mime, "Content-Length": str(size)})
    if r.status_code == 422:
        # asset with this name may have been uploaded by a parallel run
        print("already there (422)")
        return
    if r.status_code not in (200, 201):
        die(f"asset upload failed: HTTP {r.status_code}")
    a = r.json()
    print(f"asset: {a['name']}")
    print(f"url: {a['browser_download_url']}")


async def main():
    dry = "--dry-run" in sys.argv
    token = env("TELEGRAM_BOT_TOKEN")
    chat_id = env("TELEGRAM_CHAT_ID")
    msg_id = env("MESSAGE_ID", required=False)
    tag = env("TAG", required=False, default="inbox") or "inbox"

    if dry:
        if msg_id:
            print(f"would fetch message id {msg_id} (given)")
        else:
            m, media = find_latest_media_message(token, chat_id)
            mid, kind, name, mb = describe(m, media)
            print(f"would fetch message id {mid}: {kind} {name}, {mb:.1f} MB")
        return

    api_id, api_hash = int(env("TG_API_ID")), env("TG_API_HASH")
    gh_token = env("BIKAS_MUSIC_TOKEN")

    if not msg_id:
        m, media = find_latest_media_message(token, chat_id)
        mid, kind, name, mb = describe(m, media)
        msg_id = mid
        print(f"chosen message id {mid} ({kind}, ~{mb:.1f} MB)")
    msg_id = int(msg_id)

    from telethon import TelegramClient
    from telethon.sessions import StringSession

    client = TelegramClient(StringSession(), api_id, api_hash)
    await client.start(bot_token=token)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            msg, path, orig = await fetch(client, chat_id, msg_id, tmp)
            size = os.path.getsize(path)
            print(f"message id {msg_id}, file {orig}, {size / 1e6:.1f} MB")
            name = f"{datetime.date.today().isoformat()}_{msg_id}_{safe_name(orig)}"
            mime = (msg.file.mime_type if msg.file and msg.file.mime_type else None) \
                or mimetypes.guess_type(orig)[0] or "application/octet-stream"
            s = gh(gh_token)
            release = get_or_create_release(s, tag)
            upload(s, release, path, name, mime)
    finally:
        await client.disconnect()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except SystemExit:
        raise
    except Exception as e:  # never print tokens: only the exception type and text of non-secret origin
        die(f"{type(e).__name__}: {str(e)[:200]}")
