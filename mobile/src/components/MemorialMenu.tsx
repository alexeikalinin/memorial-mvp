import React from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { Memorial } from "../api/client";
import { colors } from "../theme";
import { albumCount } from "../utils/albumCount";
import { memorialActions } from "../utils/memorialActions";

type Destination = "memories" | "materials" | "chat" | "relatives" | "timeline";
type Item = {
  key: Destination;
  label: string;
  hint: string;
  icon: React.ComponentProps<typeof MaterialCommunityIcons>["name"];
};

export function MemorialMenu({ person, onOpen }: {
  person: Memorial;
  onOpen: (key: Destination) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const singleColumn = (width - 54) / fontScale < 262;
  const canRead = !!person.current_user_role;
  const items: Item[] = [];
  if (memorialActions(person).memories) items.push({
    key: "memories", label: "Воспоминания", icon: "book-open-page-variant-outline",
    hint: canRead ? albumCount(person.memories?.length ?? 0, "stories") : "Оставить историю для семьи",
  });
  if (canRead) items.push({
    key: "materials", label: "Фото и записи", icon: "image-multiple-outline",
    hint: albumCount(person.media?.length ?? 0, "media"),
  });
  if(person.allow_chat!==false) items.push({
    key: "chat", label: "Поговорить", icon: "message-text-outline",
    hint: "Разговор по воспоминаниям с источниками и голосовыми ответами",
  });
  if (canRead) items.push({
    key: "relatives", label: "Семейное дерево", icon: "family-tree",
    hint: "Близкие люди и родственные связи",
  });

  function button(item: Item, wide = false) {
    return (
      <Pressable key={item.key} accessibilityRole="button"
        accessibilityLabel={item.label} accessibilityHint={item.hint}
        onPress={() => onOpen(item.key)}
        style={({ pressed }) => [styles.tile, (wide || singleColumn) && styles.line,
          wide && styles.timeline, pressed && styles.pressed]}>
        <MaterialCommunityIcons accessible={false} color={colors.primary} name={item.icon} size={wide ? 21 : 26} />
        <Text style={[styles.label, (wide || singleColumn) && styles.lineLabel]}>{item.label}</Text>
        {(wide || singleColumn) &&
          <MaterialCommunityIcons accessible={false} color={colors.muted} name="chevron-right" size={20} />}
      </Pressable>
    );
  }
  return (
    <View style={styles.menu}>
      {items.map((item, index) => {
        if (singleColumn) return button(item);
        if (index % 2) return null;
        return <View style={styles.row} key={item.key}>
          {button(item)}{items[index + 1] && button(items[index + 1])}
        </View>;
      })}
      {canRead && button({key: "timeline", label: "История жизни", icon: "timeline-clock-outline",
        hint: "Воспоминания по датам событий"}, true)}
    </View>
  );
}

const styles = StyleSheet.create({
  menu: { gap: 9 },
  row: { flexDirection: "row", gap: 9 },
  tile: { flexGrow: 1, flexBasis: 0, minHeight: 76, alignItems: "center", justifyContent: "center",
    gap: 6, paddingVertical: 10, paddingHorizontal: 5, borderWidth: 1, borderColor: colors.border,
    backgroundColor: colors.surface, borderRadius: 16 },
  label: { color: colors.text, fontSize: 16, fontWeight: "500", lineHeight: 21, textAlign: "center" },
  line: { flexBasis: "auto", flexDirection: "row", gap: 10, minHeight: 52, paddingHorizontal: 14 },
  lineLabel: { flex: 1, textAlign: "left" },
  timeline: { minHeight: 46, borderColor: "transparent", backgroundColor: "transparent" },
  pressed: { backgroundColor: colors.warm },
});
