/** Keep operational failures actionable. Do not expose native or payment provider details. */
export function message(error:unknown) {
  const fallback = "Не удалось выполнить действие. Попробуйте ещё раз.";
  if (!(error instanceof Error)) return fallback;
  const text = error.message;
  if (/entitlement|securestore|keychain|(?:setValueWithKey|getValueWithKey|deleteValueWithKey)Async/i.test(text))
    return "Не удалось открыть защищённое хранилище устройства. Разблокируйте устройство и повторите вход. Если ошибка останется, обновите приложение.";
  const limit = /plan allows (?:a maximum of )?(\d+) memorial/i.exec(text);
  if (limit) return "Достигнут лимит мемориалов по тарифу (" + limit[1] + "). Откройте «Аккаунт и данные» в профиле, чтобы проверить условия.";
  if (("status" in error && error.status === 402) && !/[А-Яа-яЁё]/.test(text))
    return "Для этого действия не хватает возможностей тарифа. Проверьте лимиты в профиле.";
  return text || fallback;
}
