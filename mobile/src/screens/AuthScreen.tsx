import { ProviderButton } from "../components/ProviderButton";
import React, { useState } from "react";
import { Text, View, Linking, type TextInput } from "react-native";
import type { MobileApi, User } from "../api/client";
import {
  Screen,
  Logo,
  Field,
  Button,
  ErrorText,
  message,
} from "../components/UI";
import { styles as s } from "../theme";
import { signInWithGoogle } from "../auth/google";
import { signInWithYandex } from "../auth/yandex";

export function AuthScreen({
  api,
  onAuthenticated,
}: {
  api: MobileApi;
  onAuthenticated: (account: User) => void | Promise<void>;
}) {
  const [register, setRegister] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [username, setUsername] = useState(""),
    [error, setError] = useState(""),
    [oauthError, setOAuthError] = useState(""),
    [busy, setBusy] = useState(false),
    [server, setServer] = useState(api.getBaseUrl()),
    [config, setConfig] = useState(false);
  const passwordInput = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const [provider, setProvider] = useState<"Google" | "Яндекс" | null>(null);
  const oauth = async (name: "Google" | "Яндекс") => {
    if (busy) return;
    setBusy(true);
    setProvider(name);
    setError("");
    setOAuthError("");
    try {
      const account = await (name === "Google" ? signInWithGoogle(api) : signInWithYandex(api));
      if (account) await onAuthenticated(account);
    } catch (e) {
      setOAuthError(message(e));
    } finally {
      setProvider(null);
      setBusy(false);
    }
  };
  const submit = async () => {
    if (busy || !email.trim() || !password || (register && !username.trim())) return;
    setError("");
    setOAuthError("");
    setBusy(true);
    try {
      if (register)
        await api.register(
          username.trim(),
          email.trim(),
          password,
          name.trim(),
        );
      await onAuthenticated(await api.login(email.trim(), password));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen>
      <Logo />
      <View style={{ height: 24 }} />
      <Text style={s.title}>Истории, которые{"\n"}остаются с нами</Text>
      <Text style={s.subtitle}>
        Войдите в тот же аккаунт, что и на сайте. Ваши страницы и воспоминания
        будут рядом.
      </Text>
      <ProviderButton provider="Google" disabled={busy}
        busy={provider === "Google"} onPress={() => void oauth("Google")} />
      <ProviderButton provider="Яндекс" disabled={busy}
        busy={provider === "Яндекс"} onPress={() => void oauth("Яндекс")} />
      <ErrorText error={oauthError} />
      <Text style={[s.small, { textAlign: "center" }]}>
        или по электронной почте
      </Text>
      {register && (
        <>
          <Field
            label="Ваше имя"
            value={name}
            onChangeText={setName}
            textContentType="name"
          />
          <Field
            label="Имя пользователя"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
          />
        </>
      )}
      <Field
        label="Электронная почта"
        value={email}
        onChangeText={setEmail}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
        returnKeyType="next"
        submitBehavior="submit"
        onSubmitEditing={() => passwordInput.current?.focus()}
      />
      <Field
        label="Пароль"
        inputRef={passwordInput}
        value={password}
        onChangeText={setPassword}
        returnKeyType="done"
        onSubmitEditing={() => void submit()}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        autoComplete={register ? "new-password" : "current-password"}
      />
      <ErrorText error={error} />
      <Button
        label={register ? "Создать аккаунт" : "Войти"}
        busy={busy && !provider}
        disabled={busy || !email.trim() || !password || (register && !username.trim())}
        onPress={() => void submit()}
      />
      <Button
        secondary
        disabled={busy}
        label={register ? "У меня уже есть аккаунт" : "Создать аккаунт"}
        onPress={() => {
          setRegister(!register);
          setOAuthError("");
          setError("");
        }}
      />
      <Text style={s.small}>Восстановить пароль можно на сайте.</Text>
      <Button
        secondary
        label="Восстановить пароль на сайте"
        onPress={() => void Linking.openURL(api.websiteUrl("/forgot-password"))}
      />
      {__DEV__ && (
        <Button
          secondary
          disabled={busy}
          label="Настройки подключения"
          onPress={() => setConfig(!config)}
        />
      )}
      {config && (
        <View style={s.card}>
          <Field
            label="Адрес API"
            value={server}
            onChangeText={setServer}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Text style={s.small}>
            Для локальной проверки укажите сетевой адрес компьютера, доступный
            телефону.
          </Text>
          <Button
            disabled={busy}
            label="Применить адрес"
            onPress={() => {
              void (async () => {
                try {
                  await api.setBaseUrl(server.trim());
                  setConfig(false);
                  setError("");
                } catch (e) {
                  setError(message(e));
                }
              })();
            }}
          />
        </View>
      )}
    </Screen>
  );
}
