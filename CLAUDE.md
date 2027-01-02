# AI Commerce OS — notes for development sessions

Owner-facing docs are in Russian; code, comments and commit messages are in English.

**Owner rule (2026-10-11, repeated many times): the owner does not read English. Every message to the owner — chat replies, short progress notes between tool calls, final summaries, bot messages — is in Russian only. Never switch to English in anything the owner sees.**

## Owner rules (always)
- **Перепроверка перед каждым ответом (владелец, 01.01.2027, строго, все проекты).** До отправки ответа: 1) каждую цифру и ссылку сверить с первоисточником второй раз; 2) написать, что именно проверено и на каком объёме, а что не проверено; выборку не выдавать за полную проверку; 3) спросить себя «что будет с владельцем, если он поступит по этому совету, а я ошибся?»; 4) искать доводы против своего вывода, а не только за; 5) сомнение назвать в начале ответа. Владелец не должен действовать вслепую.
- **Товар и личный бренд (владелец, 01.01.2027, строго):** под именем владельца продаётся только то, что он сам проверил. Сомнительный товар не предлагать. Предлагая товар, давать точную модель с фото, ссылку, рейтинг, долю плохих отзывов, разбор жалоб и возвратов, цену продажи и предельную цену закупки; прямо писать, чего площадка не показывает (возвраты Kaspi не публикует). Формы для лепки пельменей не предлагать: владелец продавал, не лепят, много возвратов.
- **Письма в прокуратуру, полицию, суд и любые госорганы (владелец, 01.01.2027, строго):** каждое утверждение подтверждено документом владельца или нормой закона (статья, пункт, редакция на дату события); рядом с черновиком давать таблицу «утверждение → чем подтверждается → что ответить, если спросят». Чего подтвердить нельзя, в письмо не включать или прямо писать «прошу проверить». Перед отдачей владельцу перечитать письмо глазами проверяющего и сверить даты, номера и суммы с оригиналами.
- Russian only: see the bold owner rule above (2026-10-11).
- Never start work without the owner's command: first say briefly what you want and what you need from him, wait for «начинай» — this covers every creation (trial videos, images, variants), even a step discussed earlier; production goes to Sonnet helpers, Opus only assigns and checks (owner 2026-10-31, repeated); Chrome tasks go to the chat, not the bot.
- Owner rule 2026-11-11: every statement backed by a number; propose the analysis and its criteria first, get approval, run it through Sonnet helpers, answer in tables; never suggest that the owner films himself.
- **Certainty rule (owner 2026-12-29, strict): if not sure, do not assert.** Before the owner acts on any advice (documents, codes, banks, state bodies), the first line of the answer says «подтверждено» (with the primary source) or «не уверен» / «в открытых источниках нет». A contradiction found earlier is repeated every time the topic comes back, never dropped. Reason: on 21.12 a code was confirmed with «да» although the official list did not contain it, and the owner acted on it.
- **Threads every day (owner 09.12, repeated 18.12): 5 posts = 3 reach + 2 selling, alternating; reach topics only from the niche (clothes, ironing, wrinkles, toy and guests, getting ready, curtains, school uniform). Check the 3+2 split before showing any package.**
- **Threads texts (owner 28.12, strict): never mention the owner himself: no name, no age, no personal story, no invented confessions «у меня / я». Posts are warm and useful to the reader («лояльные»). A selling post must be recognisable at once: product, what it does, where to write. In chat, show the package in publishing order (reach, selling, reach, selling, reach) with the type written on every post; never group by type (owner 28.12).**
- **Threads approach (owner 2026-12-29): read `docs/analytics/ANALYSIS_THREADS_SELLERS_2026-12-29.md` before writing ANY Threads post.** Written on behalf of the shop; live product photos (frames from our videos are fine); a real reason to write today; a question that is easy to answer; no invented stock numbers and no invented customer stories. One product (iron 2 in 1) is tested fully before the next. A selling post must contain the word WhatsApp: that is how the auto-reply knows to send commenters there (`tools/threads/selling.py`).
- Publishing: every post on every platform (Reels, TikTok, Threads posts/threads) only after the owner explicitly approves that exact post. Videos one at a time. Exception: an approved Reel is also posted to Instagram Stories right after it, without asking again. Drafts live in `content/threads/`, `content/reels/`.
- `app/` (Telegram intake bot for a VPS) is parked: the owner did not approve a paid server. Do not deploy or extend it without explicit approval.
- Never add paid services or servers without the owner's explicit approval (see docs/director/DECISIONS.md).
- **Hook title style on EVERY reel (owner, 2026-11-19, main rule, from Arman Kalizharov):** red cross ❌ at the start, the hook in CAPS centred in white `#FFFFFF` (key word may be yellow `#F2E27D`), three red exclamation marks at the end (drawn red `#E53935` on video; ❗❗❗ emoji in text). Shown from frame 0 to the end. Example: «❌ ЧТО НЕЛЬЗЯ ДЕЛАТЬ С ПУХОВИКОМ ❗❗❗». Old title style is cancelled. Details: `docs/video/RULES.md`.
- **Magic first words on EVERY reel (owner, repeated 2027-01-01, strict):** the title and the first spoken phrase start with «Если», «Почему» or «Как»; extra words: «Никогда не», «Лайфхак». Applies to personal-brand and reach reels too. Count them before sending («4 из 4»). Details: `docs/content/SCRIPT_METHOD.md`.
- **Hidden-repeat check on EVERY reel (owner, 2027-01-01, strict):** speech recognition merges a stuttered phrase into one, so a clean transcript proves nothing. Transcribe every speech segment separately and run `tools/video/repeat_check.py` on the final file; the editor does it, then Arman personally, before the reel goes to the bot. Details: `docs/video/RULES.md`, last section.
- **Filler check on EVERY reel (owner, 2027-01-02, strict):** cut short pauses and stretched sounds («э-э», «м-м») INSIDE phrases, not only between them. Silence detection, transcripts and repeat_check do not see them: run `tools/video/filler_check.py` on the source and on the final file; the editor does it, then Arman personally, before the reel goes to the bot. Details: `docs/video/RULES.md`, last section.
- **Reel topics only with numbers (owner, 2027-01-01, strict):** every topic offered must show which blogger, which reel, how many views, with a link; no guesses. First filter: the topic must attract buyers (target audience per owner: solvent women aged 22-60 in Kazakhstan), not entrepreneurs; the owner does not teach business. Second filter: the owner speaks only as a businessman/entrepreneur (no psychology, family or relationship advice), and each topic must continue the previous reels, no jumping between themes. Topics live in `docs/analytics/TOPIC_BANK_REELS.md` with a status (снято / свободна): one analysis serves 5-6 days. Each day tell the owner what is filmed and what is free, offer from the bank, and update the status after filming.
- **Face filter on EVERY reel (owner, 2026-12-05, strict):** never hand the owner a reel without the face filter — without it the face looks tired and the light weak. Standard «medium» global filter, no masks, ears check 0 jumps; formula and checks in `docs/video/RULES.md`.

## Confidential data (owner, 2026-12-14, strict)
The director runs ALL owner projects; confidential documents must never fall into the wrong hands, yet every new chat must find them.
- **This repo `ai-commerce-os` is PUBLIC** (checked 2026-12-14). Never put here: ИИН/БИН, bank accounts, contracts, loan/pledge/guarantee data, addresses, phone numbers, emails, passports, court/land papers, client data, ad accounts.
- Where confidential things live (all private): finance, bank, mortgage, property, rental, car-wash sale → `finance-ipoteka`; legal, land, court → `bikas-legal`; ads and client data → `bikas-target`; raw media → `bikas-music` (releases).
- New chat: when a task touches any of these topics, first `add_repo` (access=push) and clone the repo to `/home/user/<repo>`, then read its `CLAUDE.md` (top section «Состояние») and `decisions.md`/`notes/HANDOFF.md`. Never tell the owner "I don't have this data" before attaching the private repo.
- Keep each private repo's state section current after every task, so the next chat sees it.
- Before every commit to this public repo, grep the diff for ИИН (12 digits), `KZ` + 18 chars (IBAN), phone numbers and emails; if any are found, move the content to a private repo.
- Files for the owner to download: copy to the scratchpad and send with SendUserFile, never via this repo.

## Map — where things live
Full map with staff and code folders: `MAP.md`.
- **director** → `docs/director/` (start with `docs/director/HANDOFF.md` top section «Состояние на 01.01.2027», then `docs/director/DECISIONS.md`; finance handoff — private `finance-ipoteka/notes/HANDOFF.md`); rules: `docs/director/RULES.md`.
- **content** → `docs/content/RULES.md` + skill `.claude/skills/bikas-content/SKILL.md`.
- **video** → `docs/video/RULES.md`.
- **analytics** → `docs/analytics/`.
- **CRM** → `docs/crm/` and code `crm/`, `connector/`.
- **setup and tokens** → `docs/setup/ACCESS.md` (and `docs/setup/SETUP_GUIDE.md`, `docs/setup/SOCIAL_SETUP.md`).
- **ads** → the separate private repo, see the bullet below.
- **office 3D page** → `office/`.
- **legal** → the separate private repo `sildar010386-cloud/bikas-legal` (created 2026-11-12; lawyer Асель on Opus 5.6; `land/` — земельные отношения, `civil/` — гражданское дело; read its `CLAUDE.md`; `add_repo` access=push, clone to `/home/user/bikas-legal`). Nothing from it ever goes into this public repo.
- **mortgage / finance** → the separate private repo `sildar010386-cloud/finance-ipoteka` (created 2026-11-12; Нурлан, financial consultant, Opus 5.6; commercial-real-estate mortgage **and the car-wash sale (ad: `documents/obyavlenie_avtomoyka.md`)**; read its `CLAUDE.md`; `add_repo` access=push, clone to `/home/user/finance-ipoteka`). Nothing from it ever goes into this public repo.
- **Таргет (с 2026-11-12) ведётся из этого чата:** знания и правила рекламы — в отдельном закрытом репозитории `sildar010386-cloud/bikas-target` (читать его `CLAUDE.md` и `notes/HANDOFF.md`; подключать `add_repo` с access=push, клонировать в `/home/user/bikas-target`). Всё по рекламе сохранять только туда, органику — сюда; клиентские данные в этот публичный репозиторий не класть. Отдельный чат bikas-target больше не продолжаем.

## Read first
- `docs/director/DECISIONS.md` — facts about the business and every owner decision. Source of truth; update it when a decision is made.
- `docs/director/HANDOFF.md` — current handoff (top section «Состояние на 01.01.2027»); the 2026-11-12 handoff rule and model routing are in `docs/director/RULES.md`.
- `docs/director/PLAN_V2_KZ.md` — current plan and phase order (Kazakhstan, organic content, no managers).
- `docs/director/ARCHITECTURE_V1.md` — architecture principles: economics first, code before LLM, one PostgreSQL, Telegram as UI only, no business logic in the bot, LLM provider abstraction, kill switches.

## Stack and conventions
- Python 3.11+, aiogram 3, SQLAlchemy 2 async (asyncpg in prod), Docker Compose on one VPS in Kazakhstan (personal data localization).
- Local Telegram Bot API server (files up to 2 GB); long polling, no public ports.
- Tables are created by `init_db` (create_all). Switch to Alembic before the first schema change on data that must be kept.
- Secrets only in `.env` on the server (written by `scripts/install.sh`). Never ask the owner to paste secrets or account passwords into chat.
- Deploy: owner runs `scripts/update.sh` on the server (git pull + compose rebuild) from branch `claude/ai-ecommerce-automation-3n1lgz`.

## Tests
```
pip install -e ".[dev]"
pytest                      # SQLite
TEST_DATABASE_URL=postgresql+asyncpg://user:pass@localhost/db pytest   # PostgreSQL
```
