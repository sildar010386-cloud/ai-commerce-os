#!/bin/bash
# REEL-92: owner approved 09.12, owner ordered publishing at exactly 22:00 Astana time, run by Arman (not the CRM queue). Reels direct (no trial) first, then Stories, TikTok draft; caption to the bot at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-92/REEL-92.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-92/REEL-92.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-92/caption.txt content/reels/REEL-92/ig_reel.json
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-92/caption.txt content/reels/REEL-92/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-92/REEL-92.mp4 || echo "tiktok draft failed"
