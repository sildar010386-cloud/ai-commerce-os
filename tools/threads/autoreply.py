"""Automatic replies to every new comment under the @ildar.s6 Threads posts (owner 2026-10-26), without Claude.
Short warm replies in the commenter's language (Russian or Kazakh). Owner 2026-12-28, strict: nothing about the owner himself
(name, age, family, work, business history, stories «у меня…»): not in the prompt, and PERSONAL rejects it in the answer.

  python3 tools/threads/autoreply.py            reply to new comments (after funnel.py has handled trigger words)
  python3 tools/threads/autoreply.py --dry-run  only print what would be answered
  python3 tools/threads/autoreply.py --examples offline: language, branch and exact prompts for sample comments

Rules first, AI second (docs/director/ARCHITECTURE_V1.md: code before LLM):
- trigger word («пар») -> left to funnel.py;
- comment under a SELLING post about a city, clothes, price, any question -> fixed answer with the WhatsApp link (selling.py, owner 2026-12-29);
- a bare number under a poll -> the chosen option is put into the prompt, so the model answers the choice, not «Спасибо»;
- buying intent (цена, где купить, бағасы қанша, ...) -> fixed personal reply with the WhatsApp link, 🔥 to the bot, CRM lead;
- offers of services (agencies, MLM, crypto) -> fixed polite decline;
- empty comment (sticker/photo) -> a short emoji reply;
- anything else -> a short friendly reply written by the free Workers AI model through the CRM (/api/hooks/reply);
  the model may answer SKIP (rude, spam, unclear) and its text is checked (no links, prices, @mentions, shop-speak, no assistant tone, ≤ 170 chars); support comments fall back to «Спасибо 🙏».
Runs on GitHub Actions with funnel.yml every 15 minutes. Settings: content/funnel/settings.json.
"""
import json, os, random, re, subprocess, sys, time

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
sys.path.insert(0, os.path.abspath(ROOT))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tools.crm.client import post as crm_post  # noqa: E402
from funnel import CFG, is_keyword  # noqa: E402
from replies import reply, unanswered  # noqa: E402
import selling  # noqa: E402

# reach posts only (a selling post has its own rules in selling.py): a clear wish to buy, not any «заказала», «цены выросли», «на каспи»
INTENT = re.compile(r"сколько (это |он |она )?стоит|поч[её]м|какая цена|цена\s*\?|^\W*цен[ауы]\W*$|(где|как) (это |такой |такую |можно |у вас |вас )*(купить|взять|заказать|приобрести)|"
                    r"хочу (такой|такую|купить|заказать)|(скиньте|дайте|можно) ссылк|(что|чё) (вы |же вы |же )?прода[её]те|\bвы прода[её]те|"
                    r"бағасы|бағаны|бағасын|\bбаға\b|қалай алуға|қалай алам|тапсырыс бер|сатып алу|сатып алғым", re.I)
# offers of services / promotion / MLM / crypto -> polite fixed decline (no model involved)
OFFER = re.compile(r"приведем|приведём|приводим|приведу|продвижен|раскрутк|таргетолог|настро\w+ таргет|\bsmm\b|агентств|лидогенер|клиентов (для|вам|бизнесу)|"
                   r"сетевой|млм|\bmlm\b|крипт|инвестиц|пассивный доход|пассивный заработок|заработок в интернете|"
                   r"клиент әкел|жарнама", re.I)
SUPPORT = re.compile(r"поддержива|удачи|успехов|держитесь|так держать|молодец|крутой путь|желаю|вперед|вперёд|"
                     r"класс|супер|круто|огонь|респект|интересно|спасибо|благодар|"
                     r"қолдаймын|сәттілік|сәтті|жарайсың|жарайсыз|табыс|алға|рақмет|рахмет|тілеймін", re.I)
STORY = re.compile(r"\bу меня\b|\bя тоже\b|\bтоже\b|\bтак же\b|\bтакое же\b|\bсо мной\b|\bмы тоже\b|\bмне тоже\b", re.I)
SELL_ASK = re.compile(r"прода|товар|купи|покуп|заказ|магазин|цен|стоит", re.I)
SELL_OUT = re.compile(r"продаю|продаёт|продает|товар", re.I)
LATIN_MIX = re.compile(r"[а-яёәғқңөұүһі][a-z]|[a-z][а-яёәғқңөұүһі]", re.I)
FLAG = re.compile("[\U0001F1E6-\U0001F1FF]")
# the voice of an assistant, not of a person (owner 2026-12-26, T-393: «Вы хорошо организовали свой порядок посещений, это удобно и безопасно»)
ROBOT = re.compile(r"организовал|организова(ть|н)|безопасно|(отличн|интересн|хорош|прекрасн|замечательн|мудр|хитр)\w+ (способ|подход|идея|решение|ответ|вопрос|привычк\w+)|"
                   r"(здорово|замечательно|прекрасно|отлично), что вы|это (очень )?(важно|удобно|полезно|разумно|правильно)\b|вы правильно|вы хорошо|"
                   r"понимаю вас|я вас понимаю|полностью согласен|желаю вам|спасибо, что поделились|мне (тоже )?нравится", re.I)
# nothing about the account owner (owner 2026-12-28): name, age, business history, invented stories about himself
PERSONAL = re.compile(r"ильдар|супатаев|\bмне (уже )?(\d+|сорок|за сорок|под сорок)|\b(у меня|у нас|со мной|мне тоже)\b|"
                      r"\b(мой|моя|моё|мое|мои|моего|моей|моему|моим|моими|моих|мою|моём|моем)\b|"
                      r"\bя( \w+)? (однажды|как-то|тоже|сам|раньше|когда-то|помню|жив|работа|веду|прода|уволи|глаж|нош|хожу|делаю|сделаю)|"
                      r"\bя (однажды|как-то|тоже|сам|раньше|когда-то|помню|жив|работа|веду|прода|уволи|глаж|нош|хожу|делаю|сделаю|их сделаю)|"
                      r"уволил|сотрудник|таргет|онлайн-торговл|предпринимател|(мой|свой) бизнес", re.I)
STOCK = re.compile(r"будете следить|буду рад, если", re.I)
SUPPORT_POOL = {
    "ru": ["Спасибо 🙏", "Спасибо, очень приятно!", "Спасибо за тёплые слова!",
           "Спасибо за поддержку 🙌", "Спасибо, что заглянули!"],
    "kk": ["Рақмет 🙏", "Қолдауыңызға рақмет!", "Көп рақмет 🙌"],
}
KK_LETTERS = re.compile(r"[әғқңөұүһіӘҒҚҢӨҰҮҺІ]")
KK_WORDS = re.compile(r"\b(сәлем|рақмет|қолдаймын|жақсы|сіз|сізге|сізді|мен|емес|қалай|қанша|қай|қайда|иә|жоқ|болсын|"
                      r"бағасы|тапсырыс|керек|бар ма|өте|көп|рахмет|салем|жарайсыз|жарайсың|тілеймін)\b", re.I)
BAD = re.compile(r"https?://|www\.|wa\.me|@|₸|тенге|тг\b|\bруб(\.|л|\b)|\$|\d{3,}", re.I)
SHOPSPEAK = re.compile(r"\bмы\b|\bнаш|магазин|bikas|отпариват|благодарим|рады помочь|отличный вопрос|обратную связь", re.I)
MAX_REPLY = 170
TRIES = 3   # a robot-like or forbidden answer is generated again; if all fail, the next run (15 min) tries once more
# asked directly, we never pretend: AI helps with the answers (post of 2026-11-30)
BOT_ASK = re.compile(r"\bбот\b|\bробот\b|нейросет|чат ?gpt|\bии\b.{0,20}(отвеча|пиш)|(отвеча|пиш)\w*.{0,20}\bии\b", re.I)
BOT_REPLY = "Отвечать мне помогает ИИ, я этого не скрываю 🙂"
DECLINE = {"ru": "Спасибо за предложение, пока не нужно 🙏",
           "kk": "Рақмет! Әзірге қажет емес 🙏"}
WA_REPLY = {"ru": "Спасибо! Напишите нам в WhatsApp, всё расскажем: {wa}",
            "kk": "Рақмет! WhatsApp-қа жазыңыз, бәрін айтып береміз: {wa}"}
LANG_NOTE = {
    "ru": "Язык ответа: русский.",
    "kk": "Язык ответа: КАЗАХСКИЙ. Комментарий написан по-казахски, ответь по-казахски простым разговорным языком, "
          "на «сіз», коротко, без сложных оборотов. Если не уверен в казахском — ответь SKIP.",
}
SUPPORT_NOTE = "В комментарии есть добрые слова и вопрос: коротко поблагодари и ответь на вопрос только фактами из контекста, без шаблонных фраз."
STORY_NOTE = "Человек делится своей ситуацией. Отзовись на ЕГО деталь одним предложением: весёлая история — с юмором, тяжёлая — тепло и без шуток. Без рекламы."
SYSTEM = """Ты отвечаешь людям на комментарии под постами в Threads. Посты лёгкие: быт, одежда, глажка, гости, тои. Отвечай так, как добрый и весёлый человек пишет соседу в переписке: просто, коротко, тепло.

Как отвечать:
- Одно короткое предложение, иногда два. До 120 символов. Чем короче, тем живее.
- Сначала пойми шутку или смысл комментария вместе с постом. Человек шутит — подхвати шутку и доведи её дальше. Человек рассказал про себя — отзовись на самую живую деталь.
- Обращение на «вы». Пол человека не угадывай, не пиши о нём глаголы прошедшего времени.
- Держись одной линии: если под постом уже есть разговор, не противоречь тому, что ты написал раньше.
- Вопрос задавай, только если он сам просится, и только один. Чаще хватает реплики без вопроса.
- Не больше одного эмодзи, лучше без него.

Так нельзя, это голос робота:
- Оценивать и хвалить человека: «вы хорошо организовали», «отличный способ», «интересный подход», «это удобно и безопасно», «здорово, что вы».
- Пересказывать человеку его же комментарий, давать советы и делать выводы.
- Канцелярит и вежливые заготовки: «благодарим», «рады помочь», «отличный вопрос», «спасибо за комментарий», «буду рад, если будете следить».

Примеры тона (не копируй их):
Комментарий: «Пакет с пакетами есть в каждом доме» — Ответ: «И он там самый главный»
Комментарий: «Дочь опять без шапки ушла» — Ответ: «Шапка у них живёт отдельной жизнью»
Комментарий: «Я ремонт пять лет заканчиваю» — Ответ: «Главное не торопиться 😄»
Комментарий: «Муж сам себе готовит» — Ответ: «Берегите его, таких мало»
Комментарий: «Глупый вопрос» — Ответ: «Бывает, не каждый день умные получаются»

О себе не рассказывай ничего: ни имени, ни возраста, ни города, ни семьи, ни работы, ни случаев из жизни. Не пиши «у меня», «мой», «мне тоже», «я однажды», «я сделаю». Говори о человеке, о его детали и о самой ситуации.
Если пост или комментарий рассказывает об авторе, эту историю не продолжай и ничего к ней не добавляй. Личный вопрос об авторе (кто вы, сколько лет, где живёте, чем занимаетесь) — ответь одним словом SKIP.
Не пиши «мы», «наш», «магазин», цены, ссылки, другие магазины. О товарах говори, только если человек сам спросил.
На критику отвечай спокойно и с юмором, без оправданий.
Вопрос о цене, где купить, как заказать, а также грубость, спам, политика, непонятный текст — ответь одним словом SKIP.
Выведи только текст ответа, без кавычек."""
EXAMPLE_ANSWERS = {re.sub(r"\W+", " ", x).strip().lower() for x in re.findall(r"Ответ: «(.+?)»\n", SYSTEM)}   # the same line for everybody looks like a bot
MAX_PER_RUN = 10


def detect_lang(text):
    """'kk' if the comment looks Kazakh (specific letters or common Kazakh words), else 'ru'."""
    return "kk" if KK_LETTERS.search(text or "") or KK_WORDS.search(text or "") else "ru"


def has_letters(text):
    return bool(re.search(r"[A-Za-zА-Яа-яЁёәғқңөұүһіӘҒҚҢӨҰҮҺІ]", text or ""))


def n_words(text):
    return len(re.findall(r"\w+", text or ""))


def option(post, text):
    """«3» under a numbered poll -> the text of option 3 (None when it is not a number or there is no such option)."""
    m = re.fullmatch(r"\W*(\d)\W*", text or "")
    o = m and re.search(rf"^{m[1]}[.)] *(.+)$", post or "", re.M)
    return o[1].strip() if o else None


def classify(text):
    """Branch: intent / emoji / offer / support (fixed pool, no model) / kk_manual (Kazakh, owner answers) / story / ai."""
    lang = detect_lang(text)
    if INTENT.search(text):
        return "intent"
    if not text:
        return "emoji"
    if OFFER.search(text):
        return "offer"
    if lang == "ru" and BOT_ASK.search(text) and n_words(text) <= 12:
        return "bot"
    pure = "?" not in text and not STORY.search(text) and (
        not has_letters(text) or (SUPPORT.search(text) and n_words(text) <= 5))
    if lang == "kk":
        return "support" if pure else "kk_manual"  # Kazakh never goes to the model
    if pure:
        return "support"
    if STORY.search(text):
        return "story"
    return "ai"


def build_system(lang, branch="ai", comment=""):
    note = STORY_NOTE if branch == "story" else (SUPPORT_NOTE if SUPPORT.search(comment) else "")
    return SYSTEM + "\n\n" + LANG_NOTE["ru"] + ("\n" + note if note else "")


def user_prompt(post, comment):
    return f"Пост: {post}\nКомментарий: {comment}"  # same template as replyHook in crm/cf/src/worker.js


def ai_reply(post, comment, lang="ru", branch="ai"):
    refused = []
    for _ in range(TRIES):
        ok, text = ask_model(post, comment, lang, branch, refused)
        if ok:
            return text   # an answer, or None: the model skipped the comment or the CRM is down
        refused.append(text[:200])
    return None


def ask_model(post, comment, lang, branch, refused=()):
    """(True, answer), (True, None) = nothing to say (SKIP, no connection), (False, text) = the answer failed the checks."""
    note = "\nТак ты уже написал, и это не подошло: " + "; ".join(f"«{x}»" for x in refused) + ". Напиши совсем другими словами." if refused else ""
    r = crm_post("/api/hooks/reply", {"system": build_system(lang, branch, comment) + note, "post": post[:1000], "comment": comment[:1000]})
    text = ((r or {}).get("reply") or "").strip().strip('"«»')
    if not text or text.upper().startswith("SKIP"):
        return True, None
    bad = (re.sub(r"\W+", " ", text).strip().lower() in EXAMPLE_ANSWERS or ROBOT.search(text) or PERSONAL.search(text) or BAD.search(text) or len(text) > MAX_REPLY
           or LATIN_MIX.search(text) or FLAG.search(text) or STOCK.search(text)
           or (SHOPSPEAK.search(text) and not SHOPSPEAK.search(comment))
           or (SELL_OUT.search(text) and not SELL_ASK.search(comment)))
    if bad:
        print(f"rejected: {text!r}")
        return False, text
    return True, text[0].upper() + text[1:]


def decide(c, wa):
    """(branch, answer, lead) for one comment; the only place where the order of the rules is set."""
    text, post = (c.get("text") or "").strip(), c.get("context") or c.get("post", "")
    lang = detect_lang(text)
    if c.get("selling") and text and not OFFER.search(text) and not (BOT_ASK.search(text) and n_words(text) <= 12):
        branch, answer = selling.pick(text, lang, wa, int(re.sub(r"\D", "", c["id"]) or 0), c.get("linked"))
        if branch:
            return "sell:" + branch, answer, branch in selling.LEADS
    chosen = option(post, text)
    if chosen:
        return "ai", ai_reply(post, f"{text} (это вариант «{chosen}»)", "ru", "ai"), False
    branch = classify(text)
    answer = fixed_answer(branch, lang, wa) or (ai_reply(post, text, lang, branch) if branch in ("ai", "story") else None)
    return branch, answer, branch == "intent"


def fixed_answer(branch, lang, wa):
    if branch == "intent":
        return WA_REPLY[lang].format(wa=wa)
    if branch == "emoji":
        return "🙌"
    if branch == "bot":
        return BOT_REPLY
    if branch == "offer":
        return DECLINE[lang]
    if branch == "support":
        return random.choice(SUPPORT_POOL[lang])
    return None


def fresh(c, minutes=20):
    """True if the comment is younger than `minutes` (cron runs every 15 min, so a manual-note is sent once)."""
    try:
        t = time.mktime(time.strptime(c["at"][:19], "%Y-%m-%dT%H:%M:%S")) - time.timezone
        return time.time() - t <= minutes * 60
    except Exception:
        return True


def tg(text):
    subprocess.run([sys.executable, os.path.join(ROOT, "tools", "telegram", "tg.py"), "send", text])


EXAMPLES = ["а что продаете то? удачи вам", "Честный формат… Я Азамат, мы приводим бизнесу клиентов из Тредса",
            "на самом деле ничего, все есть, наоборот расхламляюсь", "Поддерживаю!", "Қолдаймын 🙏", "Сәттілік!",
            "Сколько стоит?", "Бағасы қанша?", "не верю, все так говорят", "ИИ вместо людей — это жестоко",
            "Где купить?", "👍", "", "тоже уволила всех, держитесь", "Қай қаладансыз?",
            "у меня так же было с таргетом", "Класс!", "🔥", "Жарайсыз!"]


def examples():
    """Offline: show language, branch and the exact prompts for sample comments (no network, no CRM key)."""
    wa = f"wa.me/{CFG['whatsapp']}"
    post = "Почему я перестал тратить деньги на таргет"
    for text in EXAMPLES:
        lang = detect_lang(text)
        keyword = is_keyword(text)
        branch = "keyword(funnel.py)" if keyword else classify(text)
        print("=" * 78)
        print(f"comment : {text!r}\nlanguage: {lang}\nbranch  : {branch}")
        if keyword:
            print("answer  :", CFG["replies_kk" if lang == "kk" else "replies"][0].format(wa=wa))
        elif branch == "kk_manual":
            print("answer  : none (Kazakh, never sent to the model; Telegram note to the owner)")
        elif branch == "support":
            print("answer  : random from pool:", SUPPORT_POOL[lang])
        elif branch not in ("ai", "story"):
            print("answer  :", fixed_answer(branch, lang, wa))
        else:
            print("answer  : AI\n--- SYSTEM ---\n" + build_system(lang, branch, text) + "\n--- USER ---\n" + user_prompt(post, text))


SELL_POST = ("Кому нужен один прибор вместо двух? Утюг 2 в 1: и утюг, и отпариватель.\n\nНапишите, что гладите чаще всего: рубашки, платья или детские вещи.\n\n"
             "Для заказа ссылка на WhatsApp в шапке профиля.")
SELL_EXAMPLES = ["Шымкент", "рубашки", "Сколько стоит?", "А пуховик возьмёт?", "На каспи дешевле", "Глажу только на Новый год 😂", "Муж пусть гладит", "Бағасы қанша?", "Класс!"]
TONE = [  # (post, comment): everyday posts of December 2026
    ("Гости пишут: «Мы уже у подъезда». Что вы прячете первым?\n\nУ меня вся одежда со стула летит в спальню. Дверь закрываю и говорю: туда нельзя, там ремонт.",
     ["Ведро с водой ставлю на видное место, типа я уборкой занимаюсь)))", "Ничего не прячу, у меня только по договорённости приходят", "Себя 😂"]),
    ("Признавайтесь: что вы гладили совсем не утюгом?\n\nЯ однажды ровнял воротник горячей кружкой. Воротник ровный, рубашка пахнет кофе.",
     ["Плойкой для волос гладила воротник", "Клала брюки под матрас на ночь", "Делать вам нечего", "Я вообще не глажу"]),
    ("Сколько лет самой старой вещи, которую вы до сих пор носите?\n\nМоему свитеру лет двенадцать. Локти уже просвечивают, но выбросить не дам.",
     ["20 лет дублёнке, мама подарила", "Халату 15", "У меня папина рубашка, его уже нет", "Выбросьте уже свитер"]),
    ("Вернулись с тоя. Что снимаете первым?\n\nЯ туфли, ещё в лифте. До квартиры иду в носках, зато счастливый.",
     ["Каблуки ещё в такси", "Утягивающее бельё)))", "А вы бот?"]),
    ("Как мы, казахстанцы, провожаем гостей: «ещё по чаю», сарқыт в пакет, а потом ещё час разговоров в прихожей.\n\nСколько у вас длится прощание у двери?",
     ["Минимум час", "Мы ещё и у машины полчаса стоим", "А вас как зовут?", "Сколько вам лет?", "А вы чем занимаетесь?"]),
    ("В каждом доме есть человек, который к празднику всё постирал, погладил, накрыл стол и сел последним.\n\nКто это у вас? Самое время сказать ему спасибо.",
     ["Мама", "Это я, и спасибо никто не говорит", "Муж 😄"]),
    ("31 декабря, гости уже в лифте, а рубашка вот такая.\n\nЧто делаете: быстро гладите, надеваете жилетку сверху или весь вечер стоите к ёлке боком? 😄",
     ["Жилетка", "Боком к ёлке", "Надену другую", "Гости свои, переживут"]),
    ("Честно: ваш шкаф перед Новым годом похож на левую половину или на правую?\n\nМожно одним словом. Левые, не стесняйтесь, вас больше 😄\n(На фото слева мятая ткань, справа ровная.)",
     ["Левая", "Правая", "Левее левой"]),
    ("Каникулы до 10 января. Где сейчас школьная форма?\n\n1. Постирана, поглажена, висит в шкафу\n2. В корзине для белья\n3. Там, где её сняли в последний день\n\nТретий вариант самый честный 😄 Пишите цифру.",
     ["3", "1", "2 😂", "У нас форма на стуле живёт"]),
]


def live_examples():
    """Dry-run helper: send the sample comments to the real model (needs CRM_API_KEY), print answers, publish nothing."""
    for text in SELL_EXAMPLES:
        branch, answer, _ = decide({"id": "1", "text": text, "context": SELL_POST, "selling": True}, "wa.me/...")
        print(f"SELLING [{branch}] {text!r} -> {answer!r}")
    for post, comments in TONE:
        for text in comments:
            branch, answer, _ = decide({"id": "1", "text": text, "context": post}, "wa.me/...")
            print(f"EXAMPLE [{branch}] {text!r} -> {answer!r}")


def main(dry):
    if dry:
        live_examples()
    if CFG.get("threads_paused") and not dry:  # owner 2026-11-28: paused until the replies sound like a person, not the shop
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
        branch, answer, lead = decide(c, wa)
        if branch == "kk_manual" and not dry and fresh(c):
            tg(f"Казахский комментарий без ответа: @{c['user']} «{text}» — ответьте сами.\n{c['permalink']}")
        if branch in ("sell:complaint", "sell:doubt", "sell:cheaper") and not dry and fresh(c):
            tg(f"⚠️ Threads: @{c['user']} пишет «{text}» под постом «{c['post']}». Ответил вежливо, посмотрите сами.\n{c['permalink']}")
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
