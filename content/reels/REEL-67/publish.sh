#!/bin/bash
# REEL-67 scheduled publish (owner 2026-11-30, 16:00 Almaty)
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-67/REEL-67.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-67/REEL-67.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-67/caption.txt content/reels/REEL-67/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-67/caption.txt content/reels/REEL-67/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-67/REEL-67.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-67/caption.txt)"
