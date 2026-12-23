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


_RELATIONS = {
    "daughter": ("моя дочь", "daughter"), "son": ("мой сын", "son"),
    "mother": ("моя мама", "mother"), "father": ("мой папа", "father"),
    "wife": ("моя жена", "wife"), "husband": ("мой муж", "husband"),
    "sister": ("моя сестра", "sister"), "brother": ("мой брат", "brother"),
    "granddaughter": ("моя внучка", "granddaughter"), "grandson": ("мой внук", "grandson"),
}


def listener_answer(question, language, address):
    """Only direct identity questions. Never infer identity from a story or an account name."""
    q = re.sub(r"[\s,!?….]+", " ", question.casefold().replace("ё", "е")).strip()
    if not re.fullmatch(
        r"(?:(?:ты |вы )?(?:узнаешь|узнаете|знаешь|знаете|помнишь|помните) (?:меня|кто я)|"
        r"кто я(?: для (?:тебя|вас))?|кем я (?:тебе|вам) прихожусь|"
        r"who am i(?: to you)?|do you (?:recognize me|remember me|know who i am))", q
    ):
        return None
    relation, mode, nickname = address or (None, None, None)
    if relation not in _RELATIONS or mode not in ("informal", "formal"):
        return ("I don’t want to guess who you are. How would you like me to address you?"
                if language == "en" else "Не хочу ошибиться. Как мне к вам обращаться?")
    ru, en = _RELATIONS[relation]
    prefix = f"{nickname}, " if nickname else ""
    if language == "en":
        return prefix + ("you" if prefix else "You") + f" are my {en}."
    pronoun = "Ты" if mode == "informal" else "Вы"
    return prefix + (pronoun.lower() if prefix else pronoun) + " " + ru + "."
