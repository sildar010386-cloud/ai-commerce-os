#!/bin/bash
# REEL-84 publish (NOT approved yet, run only after the owner approves): Reels trial first, then Stories, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-84/REEL-84.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-84/REEL-84.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-84/caption.txt content/reels/REEL-84/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-84/caption.txt content/reels/REEL-84/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-84/REEL-84.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-84/caption.txt)"
