#!/bin/bash
# REEL-102 publish (uniquified re-release of REEL-77): Reels, then Stories, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-102/REEL-102.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-102/REEL-102.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-102/caption.txt content/reels/REEL-102/ig_reel.json 
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-102/caption.txt content/reels/REEL-102/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-102/REEL-102.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-102/caption.txt)"
