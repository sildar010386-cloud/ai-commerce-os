#!/bin/bash
# REEL-94: owner approved 10.12, published right away on owner order. Reels direct (no trial) first, then Stories, TikTok draft; caption to the bot at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-94/REEL-94.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-94/REEL-94.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-94/caption.txt content/reels/REEL-94/ig_reel.json
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-94/caption.txt content/reels/REEL-94/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-94/REEL-94.mp4 || echo "tiktok draft failed"
