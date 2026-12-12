#!/bin/bash
# Usage: timed_reel.sh REEL-NN HH:MM CODE  — waits until HH:MM Almaty, publishes (Reels, Stories, TikTok draft),
# sends caption + confirmation to the owner's bot, logs to content/queue/<date>.json, commits and pushes.
R=$1; T=$2; CODE=$3
cd /home/user/ai-commerce-os
D=$(TZ=Asia/Almaty date +%Y-%m-%d)
target=$(TZ=Asia/Almaty date -d "$D $T" +%s)
now=$(date +%s); [ $target -gt $now ] && sleep $((target-now))
set -a; . ./.env 2>/dev/null; set +a
bash content/reels/$R/publish.sh > /home/user/work/${R}_publish.log 2>&1
REEL=$(python3 -c "import json;print(json.load(open('content/reels/$R/ig_reel.json'))['permalink'])")
STORY=$(python3 -c "import json;print(json.load(open('content/reels/$R/ig_story.json'))['permalink'])")
python3 tools/telegram/tg.py send "$(cat content/reels/$R/caption.txt)"
python3 tools/telegram/tg.py send "✅ Ролик $CODE ($R) опубликован: Reels $REEL , Stories $STORY . Черновик в TikTok отправлен — опубликуйте его в приложении."
python3 - <<PY
import json,os,datetime
p='content/queue/$D.json'; q=json.load(open(p)) if os.path.exists(p) else []
r=json.load(open('content/reels/$R/ig_reel.json')); s=json.load(open('content/reels/$R/ig_story.json'))
q.append({"time":"$T","kind":"reel","code":"$R","title":"$CODE","type":"продающий","approved":True,"trial":"manual","note":"published by Arman at owner-ordered time, not via CRM","url":r["permalink"],"media_id":r["id"],"story":s["permalink"],"published_at":r["timestamp"],"done":"$T"})
q.sort(key=lambda x:x["time"]); json.dump(q,open(p,'w'),ensure_ascii=False,indent=1)
PY
git add content/reels/$R content/queue/$D.json
git commit -q -m "Publish $R ($CODE) at $T

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_0179yywmXJwZhXd41wwNEE8M"
git push -q origin claude/practical-mendel-vjtsd5 || (git pull -q --rebase && git push -q origin claude/practical-mendel-vjtsd5)
echo DONE $R
