"""Automatic replies to every new comment under Ildar's Threads posts (owner 2026-10-26), without Claude.
Speaks as Ildar himself (@ildar.s6, first person), in the commenter's language (Russian or Kazakh).

  python3 tools/threads/autoreply.py            reply to new comments (after funnel.py has handled trigger words)
  python3 tools/threads/autoreply.py --dry-run  only print what would be answered
  python3 tools/threads/autoreply.py --examples offline: language, branch and exact prompts for sample comments

Rules first, AI second (docs/director/ARCHITECTURE_V1.md: code before LLM):
- trigger word («пар») -> left to funnel.py;
- buying intent (цена, где купить, бағасы қанша, ...) -> fixed personal reply with the WhatsApp link, 🔥 to the bot, CRM lead;
- offers of services (agencies, MLM, crypto) -> fixed polite decline;
- empty comment (sticker/photo) -> a short emoji reply;
- anything else -> a short friendly reply written by the free Workers AI model through the CRM (/api/hooks/reply);
  the model may answer SKIP (rude, spam, unclear) and its text is checked (no links, prices, @mentions, shop-speak, ≤ 220 chars); support comments fall back to «Спасибо 🙏».
Runs on GitHub Actions with funnel.yml every 15 minutes. Settings: content/funnel/settings.json.
"""
import json, os, re, subprocess, sys, time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.abspath(ROOT))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tools.crm.client import post as crm_post  # noqa: E402
from funnel import CFG, is_keyword  # noqa: E402
from replies import reply, unanswered  # noqa: E402

INTENT = re.compile(r"цен|сколько стоит|почем|почём|где купить|как купить|как заказать|заказ|хочу такой|хочу такую|"
                    r"где взять|ссылк|доставк|каспи|kaspi|в наличии|(?<!что )(?<!чё )(?<!что же )продаете|(?<!что )(?<!чё )продаёте|"
                    r"бағасы|бағаны|бағасын|\bбаға\b|қанша|қалай алуға|қалай алам|тапсырыс|сатып алу|сатып алғым|\bбар ма\b", re.I)
# offers of services / promotion / MLM / crypto -> polite fixed decline (no model involved)
OFFER = re.compile(r"приведем|приведём|приводим|приведу|продвижен|раскрутк|таргет|\bsmm\b|агентств|лидогенер|клиентов (для|вам|бизнесу)|"
                   r"сетевой|млм|\bmlm\b|крипт|инвестиц|пассивный доход|пассивный заработок|заработок в интернете|"
                   r"клиент әкел|жарнама", re.I)
SUPPORT = re.compile(r"поддержива|удачи|успехов|держитесь|так держать|молодец|крутой путь|желаю|вперед|вперёд|"
                     r"қолдаймын|сәттілік|сәтті|жарайсың|табыс|алға", re.I)
KK_LETTERS = re.compile(r"[әғқңөұүһіӘҒҚҢӨҰҮҺІ]")
KK_WORDS = re.compile(r"\b(сәлем|рақмет|қолдаймын|жақсы|сіз|сізге|сізді|мен|емес|қалай|қанша|қай|қайда|иә|жоқ|болсын|"
                      r"бағасы|тапсырыс|керек|бар ма|өте|көп|рахмет|салем)\b", re.I)
BAD = re.compile(r"https?://|www\.|wa\.me|@|₸|тенге|тг\b|руб|\$|\d{3,}", re.I)
SHOPSPEAK = re.compile(r"\bмы\b|\bнаш|магазин|bikas|отпариват|благодарим|рады помочь|отличный вопрос|обратную связь", re.I)
MAX_REPLY = 220
FALLBACK = {"ru": "Спасибо 🙏", "kk": "Рақмет 🙏"}
DECLINE = {"ru": "Спасибо! Пока хочу пройти этот путь сам и честно показать, что получится 🙏",
           "kk": "Рақмет! Әзірге бұл жолды өзім жүріп өтіп, не болатынын шын көрсеткім келеді 🙏"}
WA_REPLY = {"ru": "Спасибо! Напишите мне в WhatsApp, всё расскажу: {wa}",
            "kk": "Рақмет! WhatsApp-қа жазыңыз, бәрін айтып беремін: {wa}"}
LANG_NOTE = {
    "ru": "Язык ответа: русский.",
    "kk": "Язык ответа: КАЗАХСКИЙ. Комментарий написан по-казахски, ответь по-казахски простым разговорным языком, "
          "на «сіз», коротко, без сложных оборотов. Если не уверен в казахском — ответь SKIP.",
}
SUPPORT_NOTE = "Это комментарий-поддержка: коротко и искренне поблагодари (если в нём есть ещё и вопрос — коротко ответь и на него, только фактами из контекста); можно добавить, что будешь рад, если человек будет следить, чем всё закончится."
SYSTEM = """Ты — Ильдар Супатаев, предприниматель из Казахстана, аккаунт @ildar.s6 в Threads. Ты сам отвечаешь на комментарии под своими постами.
Контекст о тебе (ЕДИНСТВЕННЫЕ факты, которые можно использовать): тебе 40 лет, ты из Казахстана, почти 10 лет в онлайн-торговле (с 2016 года);
отказался от таргетированной рекламы в Instagram и TikTok, потому что клиент стал стоить 6–7 тысяч вместо 500–800 тенге; расстался с примерно 10 сотрудниками;
теперь ведёшь интернет-магазин с помощью ИИ вместо менеджеров и растёшь органически через Threads; продаёшь разные товары для дома; честно делишься опытом предпринимателя.
Больше ничего о себе не знаешь: не выдумывай личный опыт, цифры, семью, долги, оборот, автомойку, недвижимость, цены, ссылки, @упоминания, другие магазины и маркетплейсы. Если спрашивают о том, чего нет в контексте (например город), не называй — скажи только то, что есть («из Казахстана 🇰🇿»), и можно спросить в ответ.
Правила ответа:
- Говори от первого лица единственного числа: «я», «мне», «у меня». Никогда «мы», «наш», «магазин», «Bikas», «отпариватель» — только если сам человек это упомянул. К человеку обращайся на «вы»; пол не угадывай, не пиши о нём глаголы прошедшего времени.
- Коротко и тепло: 1–2 предложения, не длиннее 220 символов, живой человеческий тон, не больше одного эмодзи, без восклицательных знаков подряд.
- Без клише: «благодарим за обратную связь», «рады помочь», «отличный вопрос», «спасибо за ваш комментарий».
- Откликнись на конкретную деталь комментария своими словами, не повторяй его целиком. Можно задать ОДИН простой вопрос в ответ, чтобы разговор продолжился. На слова из 1–3 слов отвечай коротко, без вопросов про то, чего человек не писал.
- Поддержка («поддерживаю», «удачи», «қолдаймын», «сәттілік», сердечки): коротко искренне поблагодари, можно: «буду рад, если будете следить, чем закончится».
- Критика или скепсис: отвечай спокойно и честно, без споров и оправданий, признай сомнение, можно сказать, что покажешь результат в следующих постах.
- Предложения услуг (агентства, «приведём клиентов», «помогу с продвижением», сетевой маркетинг, крипта): вежливо и коротко откажись: «Спасибо! Пока хочу пройти этот путь сам и честно показать, что получится».
- Вопрос о цене, где купить, как заказать — не отвечай сам, ответь одним словом SKIP.
- Грубость, спам, политика, непонятный текст — ответь одним словом SKIP.
Выведи только текст ответа, без кавычек."""
MAX_PER_RUN = 10


def detect_lang(text):
    """'kk' if the comment looks Kazakh (specific letters or common Kazakh words), else 'ru'."""
    return "kk" if KK_LETTERS.search(text or "") or KK_WORDS.search(text or "") else "ru"


def has_letters(text):
    return bool(re.search(r"[A-Za-zА-Яа-яЁёәғқңөұүһіӘҒҚҢӨҰҮҺІ]", text or ""))


def classify(text):
    """Rule branch for a comment: intent / emoji / offer / ai (support hint is separate)."""
    if INTENT.search(text):
        return "intent"
    if not text:
        return "emoji"
    if OFFER.search(text):
        return "offer"
    return "ai"


def is_support(text):
    return bool(SUPPORT.search(text)) or (bool(text) and not has_letters(text))


def build_system(lang, support):
    return SYSTEM + "\n\n" + LANG_NOTE[lang] + ("\n" + SUPPORT_NOTE if support else "")


def user_prompt(post, comment):
    return f"Пост: {post}\nКомментарий: {comment}"  # same template as replyHook in crm/cf/src/worker.js


def ai_reply(post, comment, lang="ru", support=False):
    r = crm_post("/api/hooks/reply", {"system": build_system(lang, support), "post": post, "comment": comment})
    text = ((r or {}).get("reply") or "").strip().strip('"«»')
    bad = (not text or text.upper().startswith("SKIP") or BAD.search(text) or len(text) > MAX_REPLY
           or (SHOPSPEAK.search(text) and not SHOPSPEAK.search(comment)))
    if bad:
        return FALLBACK[lang] if support else None  # fallback only for clear support comments
    return text


def fixed_answer(branch, lang, wa):
    if branch == "intent":
        return WA_REPLY[lang].format(wa=wa)
    if branch == "emoji":
        return "🙌"
    if branch == "offer":
        return DECLINE[lang]
    return None


def tg(text):
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "telegram", "tg.py"), "send", text])


EXAMPLES = ["а что продаете то? удачи вам", "Честный формат… Я Азамат, мы приводим бизнесу клиентов из Тредса",
            "на самом деле ничего, все есть, наоборот расхламляюсь", "Поддерживаю!", "Қолдаймын 🙏", "Сәттілік!",
            "Сколько стоит?", "Бағасы қанша?", "не верю, все так говорят", "ИИ вместо людей — это жестоко",
            "Где купить?", "👍", "", "тоже уволила всех, держитесь", "Қай қаладансыз?"]


def examples():
    """Offline: show language, branch and the exact prompts for sample comments (no network, no CRM key)."""
    wa = f"wa.me/{CFG['whatsapp']}"
    post = "Почему я перестал тратить деньги на таргет"
    for text in EXAMPLES:
        lang = detect_lang(text)
        keyword = is_keyword(text)
        branch = "keyword(funnel.py)" if keyword else classify(text)
        support = branch == "ai" and is_support(text)
        print("=" * 78)
        print(f"comment : {text!r}\nlanguage: {lang}\nbranch  : {branch}" + (" +support (fallback «%s»)" % FALLBACK[lang] if support else ""))
        if keyword:
            print("answer  :", CFG["replies_kk" if lang == "kk" else "replies"][0].format(wa=wa))
        elif branch != "ai":
            print("answer  :", fixed_answer(branch, lang, wa))
        else:
            print("answer  : AI\n--- SYSTEM ---\n" + build_system(lang, support) + "\n--- USER ---\n" + user_prompt(post, text))


def live_examples():
    """Dry-run helper: send the sample comments to the real model (needs CRM_API_KEY), print answers, publish nothing."""
    wa = f"wa.me/{CFG['whatsapp']}"
    post = "Казахстан 🇰🇿 Меня зовут Ильдар, мне 40 лет."
    for text in EXAMPLES:
        lang, branch = detect_lang(text), classify(text)
        answer = fixed_answer(branch, lang, wa) or ai_reply(post, text, lang, is_support(text))
        print(f"EXAMPLE [{lang}/{branch}] {text!r} -> {answer!r}")


def main(dry):
    if dry:
        live_examples()
    if CFG.get("threads_paused") and not dry:  # owner 2026-11-28: paused until the replies speak as Ildar, not the shop
        print("paused (content/funnel/settings.json threads_paused)")
        return
    wa = f"wa.me/{CFG['whatsapp']}"
    done = 0
    for c in unanswered(CFG["lookback_posts"]):
        if done >= MAX_PER_RUN:
            break
        text = (c.get("text") or "").strip()
        if is_keyword(text):
            continue  # funnel.py answers trigger words with the WhatsApp link
        lang = detect_lang(text)
        branch = classify(text)
        answer = fixed_answer(branch, lang, wa) or ai_reply(c.get("post", ""), text, lang, is_support(text))
        lead = branch == "intent"
        print(json.dumps(c, ensure_ascii=False), f"[{lang}/{branch}] ->", answer)
        if dry or not answer:
            continue
        reply(c["id"], answer)
        done += 1
        if lead:
            crm_post("/api/hooks/lead", {"source": "Threads", "user": c["user"], "text": text, "permalink": c["permalink"]})
            tg(f"🔥 Threads: @{c['user']} спросил «{text}» под постом «{c['post']}».\n"
               f"Ответил ссылкой на WhatsApp (+{CFG['whatsapp']}) — ждите сообщения.\n{c['permalink']}")
        time.sleep(15)  # a burst of replies looks like spam to Threads
    print(f"{done} replied")


if __name__ == "__main__":
    if "--examples" in sys.argv:
        examples()
    else:
        main("--dry-run" in sys.argv)
