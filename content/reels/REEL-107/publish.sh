#!/bin/bash
# REEL-107 publish (owner approved 2027-01-01): Reels straight to the page, then Stories, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
D=content/reels/REEL-107
SHA=$(git log -1 --format=%H -- $D/REEL-107.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/$D/REEL-107.mp4"
python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_reel.json
python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_story.json --story
python3 tools/tiktok/tt.py draft $D/REEL-107.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat $D/caption.txt)" && echo "caption sent"
