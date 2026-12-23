#!/bin/bash
# REEL-104: owner approved 23.12.2026. Reels (direct) -> Stories -> TikTok draft -> caption to the bot. Steps already done are skipped.
cd /home/user/ai-commerce-os; D=content/reels/REEL-104
SHA=$(git log -1 --format=%H -- $D/REEL-104.mp4)
URL="https://raw.githubusercontent.com/sildar010386-cloud/ai-commerce-os/$SHA/$D/REEL-104.mp4"
[ -f $D/ig_reel.json ] || python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_reel.json || { echo "REEL FAILED"; exit 1; }
[ -f $D/ig_story.json ] || python3 tools/instagram/publish_reel.py "$URL" $D/caption.txt $D/ig_story.json --story || echo "STORY FAILED"
[ -f $D/tiktok_draft.txt ] || { python3 tools/tiktok/tt.py draft $D/REEL-104.mp4 > /tmp/tt104.log 2>&1 && cp /tmp/tt104.log $D/tiktok_draft.txt || echo "TIKTOK FAILED"; cat /tmp/tt104.log; }
[ -f $D/caption_sent.txt ] || { python3 tools/telegram/tg.py send "$(cat $D/caption.txt)" && date -u > $D/caption_sent.txt && echo "caption sent"; }
