#!/bin/bash
# REEL-88: NOT APPROVED by the owner yet (08.12). Do not run until he says "одобряю". Not sent to the bot. Order: Reels trial first, then Stories, TikTok draft; caption goes to the bot only at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-88/REEL-88.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-88/REEL-88.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-88/caption.txt content/reels/REEL-88/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-88/caption.txt content/reels/REEL-88/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-88/REEL-88.mp4 || echo "tiktok draft failed"
