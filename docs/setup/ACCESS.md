# Доступы и подключения: Instagram, Threads, TikTok

Перенесено из CLAUDE.md 2026-11-12 без изменений.

- Instagram `@bikas.home` (business) is connected through the official Instagram API: token in env `IG_ACCESS_TOKEN`, host `graph.instagram.com` (`https://graph.instagram.com/v23.0/me?...`). Use it for profile, media and insights (`views, reach, saved, shares, ig_reels_avg_watch_time`). Do not look for Instagram in Make/Buffer; the Buffer channels `jansaya_sauda*` belong to an old account the owner does not want touched. - Threads `bikas.home` is connected too: token in env `THREADS_ACCESS_TOKEN`, host `graph.threads.net` (`https://graph.threads.net/v1.0/me?...`, post insights `views, likes, replies, reposts, quotes, shares`).
- TikTok (sandbox app «Bikas Home Publisher», Direct Post on; connected 2026-10-01, `tt.py me/videos/creator` work): keys in env `TIKTOK_CLIENT_KEY`/`TIKTOK_CLIENT_SECRET`; helper `python3 tools/tiktok/tt.py` (allowed in `.claude/settings.json`); tokens in the private repo `bikas-music` `secrets/tiktok_token.json` (owner decision; add_repo access=push). Unaudited app: direct posts are private until TikTok review, so publish via inbox drafts (`tt.py draft`, owner pastes the caption and posts in the app; decision 2026-10-01); upload host `*.tiktokapis.com` must be allowed. Setup steps: `docs/setup/SOCIAL_SETUP.md`. Instagram and Threads tokens expire ~60 days after 2026-09-30: remind the owner to regenerate them before ~2026-11-25.

## Мост Telegram → GitHub для больших видео

Облачный Bot API не отдаёт файлы больше 20 МБ. Мост `tools/telegram/bridge.py` запускается на GitHub Actions (там MTProto доступен), входит через Telethon как сам бот @bikas_content_bot, скачивает документ/видео из сообщения владельца в оригинальном качестве и загружает его файлом в релиз `inbox` закрытого репозитория `sildar010386-cloud/bikas-music`. В публичный репозиторий, артефакты workflow и логи файлы не попадают (в лог идут только id сообщения, имя файла, размер и ссылка).

- Секреты репозитория (Settings → Secrets → Actions): `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` (уже есть), **новые:** `TG_API_ID`, `TG_API_HASH` (с my.telegram.org → API development tools), `BIKAS_MUSIC_TOKEN` (fine-grained PAT, только репозиторий `bikas-music`, права Contents: read and write).
- Запуск (делает Claude): GitHub Actions → `tg-bridge.yml` → Run workflow, поля `message_id` (id сообщения; пусто = самое новое сообщение с файлом от владельца по getUpdates) и `tag` (по умолчанию `inbox`). Workflow лежит в ветке `claude/ai-ecommerce-automation-3n1lgz`, код — в `claude/practical-mendel-vjtsd5`.
- Результат: файл `ГГГГ-ММ-ДД_<id>_<имя>` в релизе `inbox` репозитория `bikas-music`; повторный запуск того же сообщения пропускает загрузку («already there»).
- Проверка без секретов Telethon: `python3 tools/telegram/bridge.py --dry-run` (покажет, какое сообщение будет взято).

- **Threads, удаление постов (проверено 28.12.2026):** у ключа нет права `threads_delete`, запрос на удаление возвращает 403. Посты удаляет владелец в приложении. При продлении ключа (до 28.01.2027) можно добавить это право.
