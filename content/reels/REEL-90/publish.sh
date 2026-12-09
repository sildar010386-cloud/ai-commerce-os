#!/bin/bash
# REEL-90: owner approved 08.12, published right away on owner order. Reels direct (no trial) first, then Stories, TikTok draft; caption to the bot at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-90/REEL-90.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-90/REEL-90.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-90/caption.txt content/reels/REEL-90/ig_reel.json
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-90/caption.txt content/reels/REEL-90/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-90/REEL-90.mp4 || echo "tiktok draft failed"
