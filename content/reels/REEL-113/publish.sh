#!/bin/bash
# REEL-113 publish (owner approved 2027-01-02, release 2027-01-03 10:00 Almaty): Reels -> Stories -> TikTok draft -> notice and caption to the bot
set -e
cd /home/user/ai-commerce-os
D=content/reels/REEL-113
[ "$(sha256sum < $D/REEL-113.mp4)" = "$(cat $D/approved.sha256)" ] || { echo "file differs from the approved one"; exit 1; }
SHA=$(git log -1 --format=%H -- $D/REEL-113.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/$D/REEL-113.mp4"
[ -f $D/ig_reel.json ] || python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_reel.json
[ -f $D/ig_story.json ] || python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_story.json --story
TT="Черновик уже в TikTok, во «Входящих»."
python3 tools/tiktok/tt.py draft $D/REEL-113.mp4 || { echo "tiktok draft failed"; TT="Черновик в TikTok не загрузился: возьмите ролик «REEL-113» из этого бота."; }
python3 tools/telegram/tg.py send "10:00. Ролик «Если утром садик и вечером садик, когда работать» вышел в Reels и Stories. $TT Опубликуйте его в TikTok, описание в следующем сообщении."
python3 tools/telegram/tg.py send "$(cat $D/caption.txt)" && echo "caption sent"
