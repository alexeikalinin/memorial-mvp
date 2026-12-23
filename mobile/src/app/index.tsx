import { useCallback, useRef } from "react";
import { styles as s, colors } from "../theme";
import { Button } from "../components/UI";
import { router } from "expo-router";
import { ActivityIndicator, Text, View } from "react-native";
import { useSession } from "../auth/session";
import { AuthScreen } from "../screens/AuthScreen";
import { MemorialListScreen } from "../screens/MemorialListScreen";

export default function Home() {
  const session = useSession();
  const googleLanding = useRef(false);
  const firstLoad = useCallback((empty: boolean) => {
    const fromGoogle = googleLanding.current;
    googleLanding.current = false;
    if (fromGoogle && empty) router.push("/create");
  }, []);
  if (!session.ready)
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator color={colors.primary} accessibilityLabel="Загрузка аккаунта" />
      </View>
    );
  if (session.error && session.api.hasSession())
    return (
      <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
        <Text style={s.text}>{session.error}</Text>
        <Button label="Повторить" onPress={session.retry} />
        <Button label="Войти заново" onPress={() => void session.logout()} />
      </View>
    );
  if (!session.user)
    return (
      <AuthScreen
        api={session.api}
        onAuthenticated={async (account, google) => {
          googleLanding.current = !!google;
          await session.authenticated(account);
        }}
        onRegistered={() => router.push("/create")}
      />
    );
  return (
    <MemorialListScreen
      api={session.api}
      user={session.user}
      onFirstLoad={firstLoad}
      onOpen={(id) => router.push(`/m/${id}`)}
      onMemories={(id) => router.push(`/m/${id}?tab=memories`)}
      onCreate={() => router.push("/create")}
      onProfile={() => router.push("/profile")}
    />
  );
}
