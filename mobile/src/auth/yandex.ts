import { Platform } from "react-native";
import Constants from "expo-constants";
import * as WebBrowser from "expo-web-browser";
import { ApiError, type MobileApi, type User } from "../api/client";
import { createLoginProof } from "./pkce";
import { YANDEX_RETURN_URI, yandexResult } from "./yandexResult";

export async function signInWithYandex(api: MobileApi): Promise<User | false> {
  if (Platform.OS === "web" || Constants.executionEnvironment === "storeClient")
    throw new Error("Вход через Яндекс доступен в установленном приложении для iPhone и Android.");
  const base = api.getBaseUrl();
  const unavailable = "Вход через Яндекс сейчас недоступен. Попробуйте позже или войдите другим способом.";
  try {
    if (!(await api.yandexStatus()).enabled) throw new Error(unavailable);
  } catch (error) {
    if (error instanceof ApiError && [404, 405, 501, 503].includes(error.status))
      throw new Error(unavailable);
    throw error;
  }
  const { challenge, verifier } = await createLoginProof();
  const result = await WebBrowser.openAuthSessionAsync(
    `${base}/auth/yandex/mobile/start?challenge=${encodeURIComponent(challenge)}`,
    YANDEX_RETURN_URI,
    { preferEphemeralSession: true },
  );
  if (result.type !== "success") return false;
  if (api.getBaseUrl() !== base)
    throw new Error("Сервер изменился во время входа. Повторите вход.");
  const ticket = yandexResult(result.url, challenge);
  if (!ticket) return false;
  return api.completeYandex(verifier, ticket);
}
