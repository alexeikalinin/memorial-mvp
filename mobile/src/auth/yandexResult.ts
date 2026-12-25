export const YANDEX_RETURN_URI = "vspomin://oauth/callback";

export function yandexResult(url: string, challenge: string): string | false {
  const invalid = "Ответ Яндекса не относится к этой попытке входа. Попробуйте ещё раз.";
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(invalid);
  }
  const args = parsed.searchParams;
  if (
    parsed.protocol !== "vspomin:" || parsed.hostname !== "oauth" ||
    parsed.pathname !== "/callback" || parsed.username || parsed.password ||
    parsed.port || parsed.hash || args.getAll("attempt").length !== 1 ||
    args.get("attempt") !== challenge || args.getAll("yandex_code").length > 1 ||
    args.getAll("yandex_error").length > 1 ||
    Array.from(args.keys()).some(key => !["attempt", "yandex_code", "yandex_error"].includes(key))
  ) throw new Error(invalid);
  if (args.has("yandex_error")) {
    if (args.has("yandex_code")) throw new Error(invalid);
    switch (args.get("yandex_error")) {
      case "cancelled": return false;
      case "existing_account":
        throw new Error("Такая почта уже зарегистрирована. Войдите прежним способом и привяжите Яндекс в профиле на сайте.");
      case "profile":
        throw new Error("Не удалось получить профиль Яндекса. Разрешите доступ к адресу электронной почты и повторите вход.");
      case "inactive":
        throw new Error("Аккаунт недоступен. Обратитесь в поддержку.");
      default:
        throw new Error("Вход через Яндекс не завершён. Повторите попытку.");
    }
  }
  const ticket = args.get("yandex_code");
  if (!ticket || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new Error(invalid);
  return ticket;
}
