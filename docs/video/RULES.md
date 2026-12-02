# Правила видео: монтаж, озвучка, движение и 3D

Перенесено из CLAUDE.md 2026-11-12 без изменений.


## Оформление заголовка-хука на ролике (владелец, 2026-11-19, по Арману Калижарову)
Заголовок, который висит весь ролик, в КАЖДОМ ролике оформляется так:

| Часть | Как |
|---|---|
| Начало | красный крест ❌ |
| Середина | текст хука ЗАГЛАВНЫМИ буквами, по центру, белым `#FFFFFF`, как у Армана (у него плашка жёлтая/белая, текст `#FFFFFF`, акцент `#F2E27D` — `REF_ANALYSIS_05.md`, `MONTAGE_REELS_BASIC.md`); ключевое слово можно жёлтым `#F2E27D` |
| Конец | три красных восклицательных знака: в ролике рисуются красным `#E53935`, в тексте (подписи, сценарии, чаты) — эмодзи ❗❗❗ |
| Цвет креста и знаков | красный `#E53935` (оттенок выбран Арманом-директором; владелец может заменить) |

Пример: ❌ ЧТО НЕЛЬЗЯ ДЕЛАТЬ С ПУХОВИКОМ ❗❗❗
Заголовок — с кадра 0 и до конца, читается в сетке профиля (правило 27.10). Прежнее оформление наших заголовков (другие цвета и шрифт) больше не используется.

## Мощные первые кадры (владелец, 2026-11-14)
Первые 3–5 с ролика — мощный момент с нашей моделью отпаривателя (ровная полоса на мятой ткани, струя пара, до/после, нагрев, компактность), взятый из заводских/чужих роликов (DECISIONS 2026-11-14). Каждый кусок: подтверждение владельца «наш товар» → **уникализация обязательна** (кадрирование/зум, цвет и свет, скорость, зеркалирование только без текста в кадре, свой звук, наши титры) → библиотека `content/reels/hooks_power/` с каталогом. Куски с чужим лицом, логотипом или водяным знаком не берём. Дальше — схема: мощный кадр → голова владельца в кружочке внизу (плюсы) → наше сырьё → «ПАР».

## Какой монтаж по типу ролика (владелец, 2026-11-15)
| Тип ролика | Монтаж |
|---|---|
| Продающий | **стандартный** (схема ниже, как REEL-57 v2) |
| Рассказы владельца, жизненные ситуации, личный бренд | **лёгкий** (владелец в кадре) |
Если владелец сам назвал вид монтажа — делать как сказал.

## Продающий ролик — схема (владелец, 2026-11-15, строго)
Владелец — ТОЛЬКО маленький кружок в правом нижнем углу, на всём ролике. Весь экран — товар в работе: мощные кадры (`bikas-music/power_frames/ready/`) и наше сырьё, смена каждые 2–3 с, первые 3 с — самый мощный эффект. Голову на весь экран в продающих не ставить никогда. Личный бренд (голова в кадре) — только по просьбе владельца.

## Два вида монтажа (владелец, 2026-11-13)
Какой монтаж нужен, владелец говорит сам, когда присылает видео. Не сказал — спросить, не угадывать.

| Вид | Что входит |
|---|---|
| **Лёгкий монтаж** | 1) вырезать все паузы; 2) вырезать звуки-паразиты («э-э», «м-м» и т. п.); 3) вырезать лишние моменты (оговорки, повторы, неудачные куски); 4) субтитры на весь ролик; 5) ускорить, чтобы ролик не казался нудным (ориентир 1,2 — `MONTAGE_REELS_BASIC.md`). Больше ничего не добавлять. |
| **Стандартный монтаж** | всё, что в лёгком, **плюс** наши эффекты: HyperFrames (`tools/video/hyperframes/fx.py`), 3D-вставки (`tools/video/remotion/`), SFX, музыка, PiP — по `docs/video/MONTAGE_REELS_BASIC.md` и правилам ниже. |

- **Reels montage (owner, 2026-10-24): follow Arman's reels-basic rules** — `docs/video/MONTAGE_REELS_BASIC.md` (15 key rules, L-lessons, captions/hook/inserts/SFX/loudness, Groq STT). Kit (skill, scripts, fonts, SFX) in private `bikas-music/reels-basic`; their music is NOT used in selling reels. Owner films a talking head daily + product B-roll; Claude edits (cuts, speed 1.2, subtitles on every reel, PiP head, 3D where it fits, SFX, our music) and sends to the bot for approval. ElevenLabs will be dropped later → Groq `whisper-large-v3` (needs GROQ_API_KEY + host api.groq.com allowed).
- **Motion style + 3D (owner, 2026-10-15):** reels use the HyperFrames fx layer (`tools/video/hyperframes/fx.py`: compact top-band widgets, callout on a real crease, before/after wipe only when the same garment is visibly creased → smooth, 3–5 quiet SFX via `tools/video/add_sfx.py`) and, where footage is missing, 2–3 s Remotion/Three.js 3D inserts textured with a photo of our own garment (`tools/video/remotion/`). Effects in moderation, only where they fit; check every second before sending, self-score ≥ 7/10, never send raw drafts.
- Content workflow (owner-approved, free): owner uploads raw clips as assets of a GitHub Release (tag `raw-NN`) in this repo; Claude downloads them in the session, reviews frames (contact sheets to save usage), edits 9:16 videos with ffmpeg, voices them with ElevenLabs (env `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`; host `api.elevenlabs.io` must be allowed), burns subtitles from the script, and sends finished MP4s to the owner in chat. Scripts: `docs/content/CONTENT_PLAYBOOK.md`.
- Voice: owner-approved ElevenLabs settings and stress rules in `content/voice/VOICE.md` (model `eleven_multilingual_v2`, never `eleven_v3`). Video builder: `tools/video/`. Video production order (owner-approved): `docs/content/CONTENT_PLAYBOOK.md` §12; background music from the private repo `sildar010386-cloud/bikas-music` (add_repo + clone), catalog and mix settings in `content/music/`.

## Что можно вырезать в говорящей голове (владелец, 30.11, обязательно)
- Вырезать ТОЛЬКО: паузы, «а», «э», «м», явные оговорки и неудачные дубли (оставлять последний удачный).
- Смысловой текст владельца НЕ вырезать никогда — даже если его нет в сценарии, он кажется лишним или распознавание его плохо слышит. Это его опыт и его слова.
- «Слова-паразиты» как смысловые обороты («и знаю, о чём говорю», «если честно» и т.п.) — не трогать без отдельной просьбы владельца.
- Сомневаешься — оставь и спроси.
- **Короткие паузы, тихие «м-м»/«э-э», протяжки и заминки внутри фраз вырезать сразу и все (владелец 01.12, повторно).** Проверка не только по порогу тишины: на каждом стыке и внутри длинных фраз смотреть энергию по спектру (низкий гул без слов) и слова, которые распознавание «растягивает» (> 0,4 с). Перед сдачей — прослушать/проверить каждую фразу на заминки.

## Хук начинается с волшебного слова (владелец, 02.12.2026)
Заголовок ролика и первая фраза поста начинаются со слов **«Если…», «Почему…», «Как…»**. Владелец: «изначально сказал, чтобы заголовок начинался со слова «если»… нету наших волшебных слов». Пример: «❌ ЕСЛИ МАГАЗИН ПРОСИТ ПЕРЕВОД НА КАРТУ ❗❗❗». Заголовок без этих слов («МАГАЗИН ПРОСИТ… НЕ ПЛАТИТЕ») — ошибка.
