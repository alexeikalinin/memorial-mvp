import { styles as s, colors } from "../theme";
import { Link } from "expo-router";
import { View, Text } from "react-native";
export default function NotFound() {
  return (
    <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>
      <Text style={s.text}>Страница не найдена</Text>
      <Link style={{ color: colors.primary, fontSize: 17, paddingVertical: 14 }} href="/">Мои страницы</Link>
    </View>
  );
}
