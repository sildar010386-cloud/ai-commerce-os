#!/bin/bash
# REEL-71 publish (owner approved 2026-12-03): Stories first, then Reels trial, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-71/REEL-71.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-71/REEL-71.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-71/caption.txt content/reels/REEL-71/ig_story.json --story
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-71/caption.txt content/reels/REEL-71/ig_reel.json --trial manual
python3 tools/tiktok/tt.py draft content/reels/REEL-71/REEL-71.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-71/caption.txt)"
