"""Comments under selling posts must lead to WhatsApp (owner 2026-12-29). No network."""
import os, sys, unittest
os.environ.setdefault("THREADS_ACCESS_TOKEN", "x")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import autoreply as a  # noqa: E402
import replies as r  # noqa: E402
import selling as s  # noqa: E402

WA = "wa.me/1"


class Selling(unittest.TestCase):
    def go(self, text, selling=True, post=a.SELL_POST, linked=False, i="0"):
        self.sent = []
        a.crm_post = lambda path, body: self.sent.append(body) or {"reply": "Главное, что праздник"}
        return a.decide({"id": i, "text": text, "context": post, "selling": selling, "linked": linked}, WA)

    def test_interested_people_get_the_link(self):
        for text, want in (("Шымкент", "city"), ("из Астаны", "city"), ("Караганда 🙋", "city"), ("Алматы", "city"), ("Бишкек", "city"),
                           ("рубашки", "clothes"), ("Детские вещи, каждый день", "clothes"), ("платья и брюки", "clothes"),
                           ("Сколько стоит?", "interest"), ("цена", "interest"), ("+", "interest"), ("Хочу", "interest"), ("интересно", "interest"), ("Есть на каспи?", "interest"),
                           ("Какая гарантия", "interest"), ("рассрочка есть?", "interest"), ("Бағасы қанша?", "interest"), ("Маған керек", "interest"),
                           ("А пуховик возьмёт?", "question"), ("Шторы можно?", "question"), ("Как заливать воду", "question"), ("Не течёт?", "question")):
            for i in ("0", "1", "2"):
                branch, answer, lead = self.go(text, i=i)
                self.assertEqual((branch, lead), ("sell:" + want, True), text)
                self.assertIn(WA, answer, text); self.assertEqual(self.sent, [], text)

    def test_city_form(self):
        self.assertIn("В Караганду", self.go("Караганда")[1]); self.assertIn("бесплат", self.go("Тараз")[1])
        self.assertNotIn("Казпочтой", self.go("Алматы")[1])

    def test_critics_are_not_leads(self):
        for text, want in (("На каспи дешевле", "cheaper"), ("Дорого", "cheaper"), ("на пдд 13к", "cheaper"), ("развод", "doubt"),
                           ("Купила у вас, сломался", "complaint")):
            branch, answer, lead = self.go(text)
            self.assertEqual((branch, lead), ("sell:" + want, False), text); self.assertTrue(answer)

    def test_jokes_and_thanks_stay_human(self):
        for text in ("Я вообще не глажу", "Муж пусть гладит", "У меня уже есть такой", "Глажу только на Новый год 😂"):
            self.assertIn(self.go(text)[0], ("ai", "story"), text)
        self.assertEqual(self.go("Класс!")[0], "support")
        self.assertEqual(self.go("Мы приводим клиентов из Тредса")[0], "offer")
        self.assertEqual(self.go("Это бот отвечает?")[0], "bot")

    def test_second_question_does_not_repeat_the_link(self):
        self.assertEqual(self.go("А гарантия?", linked=True)[1], s.RU["again"][0])

    def test_reach_posts(self):
        for text in ("Заказала платье, не пришло", "цены на всё выросли", "Взяла на каспи свитер", "Я ценю уют", "Шымкент", "рубашка"):
            self.assertIn(self.go(text, selling=False, post="Что наденете?")[0], ("ai", "story"), text)
        for text in ("Сколько стоит?", "Где купить такой?", "а что продаете то?", "Как заказать", "цена?", "Бағасы қанша?"):
            branch, answer, lead = self.go(text, selling=False, post="Что наденете?")
            self.assertEqual((branch, lead), ("intent", True), text); self.assertIn(WA, answer)

    def test_number_under_a_poll(self):
        poll = "Где форма?\n\n1. В шкафу\n2. В корзине\n3. На полу\n\nПишите цифру."
        self.assertEqual(self.go("3", selling=False, post=poll)[:2], ("ai", "Главное, что праздник"))
        self.assertIn("На полу", self.sent[0]["comment"])
        self.assertIsNone(a.option(poll, "5")); self.assertIsNone(a.option(poll, "20 лет"))

    def test_no_price_no_owner_no_pressure(self):
        for x in [y for v in s.RU.values() for y in v] + s.KK + a.CFG["replies"] + a.CFG["replies_kk"]:
            t = x.format(wa="", city="Тараз")
            self.assertNotRegex(t, r"(?i)ильдар|₸|тенге|\d|осталось|только сегодня|\bмне\b|\bя\b"); self.assertLess(len(t), 170)

    def test_linked(self):
        conv = [{"id": "1", "username": "u"}, {"id": "2", "username": r.ME, "text": "пишите " + WA, "replied_to": {"id": "1"}},
                {"id": "3", "username": "u"}, {"id": "4", "username": "v"}]
        by = {c["id"]: c for c in conv}
        self.assertTrue(r.linked(conv[2], conv, by)); self.assertFalse(r.linked(conv[3], conv, by))


if __name__ == "__main__":
    unittest.main()
