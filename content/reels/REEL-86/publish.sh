#!/bin/bash
# REEL-86: NOT approved yet. Run only after the owner approves this exact reel. Reels trial first, then Stories, TikTok draft. No caption sent to the bot.
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-86/REEL-86.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-86/REEL-86.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-86/caption.txt content/reels/REEL-86/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-86/caption.txt content/reels/REEL-86/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-86/REEL-86.mp4 || echo "tiktok draft failed"
