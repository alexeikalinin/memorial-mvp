import { styles as s } from "../../theme";
import { Button } from "../../components/UI";
import { useLocalSearchParams, router } from "expo-router";
import { Text, View } from "react-native";
import { useSession } from "../../auth/session";
import { MemorialScreen } from "../../screens/MemorialScreen";
import { AuthScreen } from "../../screens/AuthScreen";

export default function Person() {
  const { id, signin, welcome, tab, ref } = useLocalSearchParams<{ id: string; signin?: string; welcome?: string; tab?: string; ref?:string }>();
  const { api, ready, user, authenticated } = useSession();
  if (!ready) return null;
  const parsed = Number(id);
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    return (
      <View>
        <Text style={s.text}>Некорректная ссылка на страницу</Text>
        <Button label="На главную" onPress={() => router.replace("/")} />
      </View>
    );
  if (signin === "1" && !user)
    return <AuthScreen api={api} onAuthenticated={authenticated} />;
  return (
    <MemorialScreen
      key={`${parsed}:${user?.id ?? "guest"}`}
      api={api}
      id={parsed}
      initialTab={tab==="memories"?undefined:tab} focus={Number(ref)}
      startInMemories={tab === "memories" && welcome !== "1" && !!user}
      welcome={welcome === "1"}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpen={(next) => router.push(`/m/${next}`)}
    />
  );
}
