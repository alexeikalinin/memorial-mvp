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
export function AuthScreen({
  api,
  onAuthenticated,
  onRegistered,
}: {
  api: MobileApi;
  onAuthenticated: (account: User, google?: boolean) => void | Promise<void>;
  onRegistered?: () => void;
}) {
  const [register, setRegister] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [name, setName] = useState(""),
    [username, setUsername] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [server, setServer] = useState(api.getBaseUrl()),
    [config, setConfig] = useState(false);
  const passwordInput = React.useRef<React.ComponentRef<typeof TextInput>>(null);
  const finish = async (account: User, created = false, google = false) => {
    await onAuthenticated(account, google);
    // Only the home route opts in. A memorial sign-in keeps its own destination.
    if (created) onRegistered?.();
  };
  const submit = async () => {
    if (busy || !email.trim() || !password || (register && !username.trim())) return;
    setError("");
    setBusy(true);
    try {
      if (register)
        await api.register(
          username.trim(),
          email.trim(),
          password,
          name.trim(),
        );
      await finish(await api.login(email.trim(), password), register);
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
      <Button
        secondary
        label="Продолжить с Google"
        busy={busy}
        onPress={() => {
          void (async () => {
            setBusy(true);
            setError("");
            try {
              const account = await signInWithGoogle(api);
              if (account) await finish(account, false, true);
            } catch (e) {
              setError(message(e));
            } finally {
              setBusy(false);
            }
          })();
        }}
      />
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
        busy={busy}
        disabled={!email.trim() || !password || (register && !username.trim())}
        onPress={() => void submit()}
      />
      <Button
        secondary
        disabled={busy}
        label={register ? "У меня уже есть аккаунт" : "Создать аккаунт"}
        onPress={() => {
          setRegister(!register);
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
