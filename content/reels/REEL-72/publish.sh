#!/bin/bash
# REEL-72 publish (owner approved 2026-12-03, release 18:00 Almaty): Stories first, then Reels trial, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-72/REEL-72.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-72/REEL-72.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-72/caption.txt content/reels/REEL-72/ig_story.json --story
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-72/caption.txt content/reels/REEL-72/ig_reel.json --trial manual
python3 tools/tiktok/tt.py draft content/reels/REEL-72/REEL-72.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-72/caption.txt)"
