#!/bin/bash
# REEL-68 publish now (owner approved 2026-12-02)
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-68/REEL-68.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-68/REEL-68.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-68/caption.txt content/reels/REEL-68/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-68/caption.txt content/reels/REEL-68/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-68/REEL-68.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-68/caption.txt)"
