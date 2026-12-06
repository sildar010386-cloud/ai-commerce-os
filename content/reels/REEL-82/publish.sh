#!/bin/bash
# REEL-82 publish (owner approved 2026-12-06, release 19:00 Almaty by Arman via send_later, not via the CRM queue): Reels trial first, then Stories, TikTok draft, caption to the bot
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-82/REEL-82.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-82/REEL-82.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-82/caption.txt content/reels/REEL-82/ig_reel.json --trial manual
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-82/caption.txt content/reels/REEL-82/ig_story.json --story
python3 tools/tiktok/tt.py draft content/reels/REEL-82/REEL-82.mp4 || echo "tiktok draft failed"
python3 tools/telegram/tg.py send "$(cat content/reels/REEL-82/caption.txt)"
