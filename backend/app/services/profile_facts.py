"""Only answer unambiguous questions about the current memorial."""
import re


def profile_answer(question, memorial, language):
    q = re.sub(r"\s+", " ", question.casefold().replace("ё", "е")).strip(" .!?…")
    english = language == "en"
    if q in {"как тебя зовут", "как вас зовут", "как твое имя", "как ваше имя",
             "как тебя звали", "назови свое полное имя", "как тебя зовут полностью",
             "what is your name", "what's your name", "what’s your name", "what is your full name"}:
        return ("My name is " if english else "Меня зовут ") + memorial.name.strip() + "."
    for questions, date, label in [
        ({"когда ты родился", "когда ты родилась", "когда вы родились", "когда у тебя день рождения",
          "when were you born"}, memorial.birth_date, "Date of birth" if english else "Дата рождения"),
        ({"когда ты умер", "когда ты умерла", "когда ты ушел из жизни", "когда ты ушла из жизни",
          "when did you die"}, memorial.death_date, "Date of death" if english else "Дата ухода"),
    ]:
        if q in questions and date:
            return f"{label} — {date.strftime('%Y-%m-%d' if english else '%d.%m.%Y')}."
    return None
