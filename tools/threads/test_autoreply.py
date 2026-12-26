"""python3 -m unittest discover -s tools/threads -p "test_*.py"   (no network)"""
import os, sys, unittest
os.environ.setdefault("THREADS_ACCESS_TOKEN", "x")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import autoreply as a  # noqa: E402
import replies as r  # noqa: E402


class Tone(unittest.TestCase):
    def ask(self, *answers):
        it, self.calls = iter(answers), []
        a.crm_post = lambda path, body: self.calls.append(body) or next(it)
        return a.ai_reply("пост", "у нас без звонка не ходят")

    def test_robot_answer_is_generated_again(self):
        bad = {"reply": "Вы хорошо организовали свой порядок посещений, это удобно и безопасно для вас."}
        self.assertEqual(self.ask(bad, {"reply": "мои звонят уже из лифта"}), "Мои звонят уже из лифта")
        self.assertIsNone(self.ask(bad, bad, bad))
        self.assertEqual(len(self.calls), 3)
        self.assertNotIn("не подошло", self.calls[0]["system"]); self.assertIn("не подошло", self.calls[1]["system"])
        self.assertLess(len(self.calls[2]["system"]), 4000)
        for s in ("отдам за 5 руб.", "рублей сто", "стоит 5 тенге"):
            self.assertIsNone(self.ask(*[{"reply": s}] * 3))

    def test_skip_and_no_connection_do_not_repeat(self):
        self.assertIsNone(self.ask({"reply": "SKIP"})); self.assertEqual(len(self.calls), 1)
        self.assertIsNone(self.ask(None)); self.assertEqual(len(self.calls), 1)

    def test_lively_answers_pass_copies_do_not(self):
        self.assertEqual(len(a.EXAMPLE_ANSWERS), 5)
        for s in ("Не дам, привык к нему", "Зато рубашка ароматная", "У вас халат на пенсии уже", "Именно его снимают первым, да"):
            self.assertEqual(self.ask({"reply": s}), s)
        self.assertEqual(self.ask({"reply": "Берегите его, таких мало."}, {"reply": "Мои звонят от подъезда"}), "Мои звонят от подъезда")   # copied from the prompt
        for branch in ("ai", "story"):
            self.assertLess(len(a.build_system("ru", branch, "спасибо")), 4000)

    def test_bot_question_is_answered_honestly(self):
        for s in ("А вы бот?", "это робот пишет", "вам ИИ отвечает?"):
            self.assertEqual(a.classify(s), "bot")
        self.assertIn("ИИ", a.fixed_answer("bot", "ru", ""))
        for s in ("Плойкой для волос гладила воротник", "работаю допоздна", "куплю боты к тою"):
            self.assertNotEqual(a.classify(s), "bot")

    def test_context_has_whole_post_and_talk(self):
        me, post = r.ME, "Что прячете первым?\n\nГоворю: там ремонт."
        conv = [{"id": "1", "username": "u", "text": "ведро на видное место"}, {"id": "2", "username": me, "text": "и швабру", "replied_to": {"id": "1"}},
                {"id": "3", "username": "u", "text": "точно)", "replied_to": {"id": "2"}}]
        by = {c["id"]: c for c in conv}
        self.assertEqual(r.context(post, conv[2], by), post + "\nРазговор под постом:\nчеловек: ведро на видное место\nты: и швабру")
        self.assertEqual(r.context(post, conv[0], by), post)
        self.assertLessEqual(len(r.context("а" * 3000, conv[2], by)), 1000)


if __name__ == "__main__":
    unittest.main()
