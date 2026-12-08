#!/bin/bash
# REEL-87: owner approved 07.12, published 08.12 09:00 Almaty on owner order (not via the CRM queue). Caption goes to the bot at publish time.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-87/REEL-87.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-87/REEL-87.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-87/caption.txt content/reels/REEL-87/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-87/caption.txt content/reels/REEL-87/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-87/REEL-87.mp4 || echo "tiktok draft failed"
