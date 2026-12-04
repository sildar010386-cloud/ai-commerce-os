#!/bin/bash
# REEL-75 (uniquified re-release, owner 2026-12-04): ONLY Instagram Reels trial MANUAL - no Stories, no TikTok, no bot caption
set -e
cd /home/user/ai-commerce-os
SHA=$(git log -1 --format=%H -- content/reels/REEL-75/REEL-75.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/content/reels/REEL-75/REEL-75.mp4"
python3 tools/instagram/publish_reel.py "$URL" content/reels/REEL-75/caption.txt content/reels/REEL-75/ig_reel.json --trial manual
