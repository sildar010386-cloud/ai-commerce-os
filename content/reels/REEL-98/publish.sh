#!/bin/bash
# REEL-98: owner approved 12.12, owner ordered publishing at exactly 20:00 Almaty, run by Arman (not the CRM queue). Reels direct (no trial) first, then Stories, TikTok draft; caption to the bot at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-98/REEL-98.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-98/REEL-98.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-98/caption.txt content/reels/REEL-98/ig_reel.json
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-98/caption.txt content/reels/REEL-98/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-98/REEL-98.mp4 || echo "tiktok draft failed"
