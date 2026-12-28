"""Rules for comments under SELLING posts (owner 2026-12-29: everyone interested goes to WhatsApp). Code only, no model:
under a post that sells, an answer must never be a joke instead of the way to order, and must never invent a product fact.
A post is selling when it names WhatsApp itself (replies.unanswered sets c["selling"]).

pick(text, lang, wa, seed, linked) -> (branch, answer) or (None, None) when the comment is not about buying.
Branches: complaint, doubt, cheaper (no lead), city, clothes, interest, question (leads).
The price is never named here (owner rule): it is told in WhatsApp."""
import re

COMPLAINT = re.compile(r"(купил|заказал|брал|взял)\w* у вас|не приш(ёл|ел|ла|ло)|сломал|верните|возврат денег|не отвечаете", re.I)
DOUBT = re.compile(r"обман|развод\b|разводил|мошен|кидал[ыао]|\bлохотрон|не верю|алдау", re.I)
CHEAPER = re.compile(r"дешевле|\bдорого\b|дороговато|пиндуодуо|pinduoduo|\bпдд\b|перекуп|накрутк|қымбат|арзан", re.I)
NEGATIVE = re.compile(r"\bне (глажу|гладим|глажим|нужен|нужно|надо|люблю)|никогда|ничего|ненавижу|\bуже есть\b|\bуже купил", re.I)
CLOTHES = re.compile(r"рубаш|плать|брюк|\bштан|костюм|пиджак|пальто|детск|футболк|форм[ауы]\b|блуз|юбк|штор|постель|скатерт|бель[её]", re.I)
INTEREST = re.compile(r"^\W*[+➕]+\W*$|\bхочу\b|\bберу\b|\bвозьму\b|\bкуплю\b|\bнужен\b|\bнужна\b|\bмне (бы|тоже|такой|надо|нужно)\b|\bинтерес(но|ует|ен)\b|"
                      r"\bцен[ауы]?\b|ценник|прайс|сколько|поч[её]м|заказ|доставк|отправля|в наличии|рассрочк|кредит|гаранти|адрес|самовывоз|номер|ссылк|каспи|kaspi|"
                      r"подробн|подскаж|расскаж|покаж|\bфото|\bвидео|актуально|бағасы|бағаны|қанша|тапсырыс|жеткіз|сатып ал|керек|\bбар ма\b|\bалам\b|қызықты", re.I)
QUESTION_WORD = re.compile(r"^\W*(а |и )?(как|какой|какая|какие|где|когда|можно|подойд|это|есть|чем|qalai|қалай|қайда|қандай)\b", re.I)
JOKE = re.compile(r"😂|🤣|😄|\){2,}|ха-?ха", re.I)
# stem -> "куда?"; Kazpost delivery inside Kazakhstan is free (DECISIONS 2026-10-04)
CITIES = [("астан", "Астану"), ("шымкент", "Шымкент"), ("караганд|қарағанд", "Караганду"), ("актоб|ақтөбе", "Актобе"), ("тараз", "Тараз"),
          ("павлодар", "Павлодар"), ("усть-?\\s?каменогорск|оскемен|өскемен", "Усть-Каменогорск"), ("семе[йея]", "Семей"), ("атырау", "Атырау"),
          ("костана|қостана", "Костанай"), ("кызылорд|қызылорд", "Кызылорду"), ("уральск|орал\\b", "Уральск"), ("петропавл", "Петропавловск"),
          ("актау|ақтау", "Актау"), ("темиртау|теміртау", "Темиртау"), ("туркестан|түркістан", "Туркестан"), ("кокшетау|көкшетау", "Кокшетау"),
          ("талдыкорган|талдықорған", "Талдыкорган"), ("экибастуз|екібастұз", "Экибастуз"), ("жезказган|жезқазған", "Жезказган"),
          ("балхаш|балқаш", "Балхаш"), ("каскелен|қаскелең", "Каскелен"), ("конаев|қонаев|капчага", "Конаев"), ("жанаозен|жаңаөзен", "Жанаозен"),
          ("рудн(ый|ом|ого)", "Рудный"), ("степногорск", "Степногорск"), ("сатпаев|сәтбаев", "Сатпаев")]
ALMATY = re.compile(r"\bалмат|\bалма-?ат", re.I)
ABROAD = re.compile(r"\bмоскв|\bроссия|\bроссию|\bпитер|бишкек|ташкент|кыргыз|киргиз|узбекистан|новосибирск|омск\b|казань", re.I)

RU = {
    "complaint": ["Давайте разберёмся. Напишите нам в WhatsApp, что случилось, поможем: {wa}"],
    "doubt": ["Осторожность понятна 🙏 Сначала задайте любые вопросы в WhatsApp, это ни к чему не обязывает: {wa}"],
    "cheaper": ["Сравнивайте спокойно, это правильно 🙏 Будут вопросы по нашему утюгу, ответим."],
    "almaty": ["Мы тоже из Алматы 🙌 Напишите в WhatsApp, подскажем, как удобнее получить: {wa}"],
    "city": ["В {city} отправляем Казпочтой, доставка бесплатная. Напишите в WhatsApp, подскажем по заказу: {wa}",
             "{city}: доставка Казпочтой бесплатная. По заказу ответим в WhatsApp: {wa}"],
    "abroad": ["По Казахстану доставка Казпочтой бесплатная. Про другую страну уточним в WhatsApp: {wa}"],
    "clothes": ["На базе он гладит как обычный утюг, а без базы отпаривает на вешалке. Напишите в WhatsApp, что за вещь и ткань, подскажем: {wa}",
                "Понятно 🙌 Напишите в WhatsApp, какая ткань, и подскажем, подойдёт ли он вам: {wa}"],
    "interest": ["Спасибо за интерес! Цену, наличие и доставку подскажем в WhatsApp: {wa}",
                 "Цену и условия расскажем в WhatsApp, там же поможем оформить: {wa}",
                 "Спасибо! Цену и доставку подскажем в WhatsApp: {wa}"],
    "question": ["Хороший вопрос, лучше ответить подробно. Напишите нам в WhatsApp: {wa}",
                 "Подробно ответим в WhatsApp, пишите: {wa}"],
    "again": ["По этому тоже ответим в WhatsApp, ссылка чуть выше 👆"],
}
KK = ["Рақмет! WhatsApp-қа жазыңыз, бәрін айтып береміз: {wa}"]
LEADS = {"city", "clothes", "interest", "question"}


def city(text):
    if ALMATY.search(text):
        return "almaty", ""
    for stem, to in CITIES:
        if re.search(r"\b(?:" + stem + ")", text, re.I):
            return "city", to
    return ("abroad", "") if ABROAD.search(text) else (None, "")


def pick(text, lang, wa, seed=0, linked=False):
    text = text or ""
    branch, key, to = None, None, ""
    where, to = city(text)
    asks = "?" in text or bool(QUESTION_WORD.search(text))
    if COMPLAINT.search(text):
        branch = "complaint"
    elif DOUBT.search(text):
        branch = "doubt"
    elif CHEAPER.search(text):
        branch = "cheaper"
    elif NEGATIVE.search(text) and "?" not in text:
        return None, None
    elif where:
        branch, key = "city", where
    elif INTEREST.search(text):
        branch = "interest"
    elif CLOTHES.search(text) and not JOKE.search(text):
        branch = "question" if asks else "clothes"
    elif asks and not JOKE.search(text):
        branch = "question"
    if not branch:
        return None, None
    if lang == "kk":   # Kazakh: only one checked phrase, and nothing for critics (the owner answers)
        return (branch, KK[0].format(wa=wa)) if branch in LEADS else (None, None)
    if linked and branch in LEADS:
        return branch, RU["again"][0]
    pool = RU[key or branch]
    return branch, pool[seed % len(pool)].format(wa=wa, city=to)
