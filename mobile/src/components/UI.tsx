import React from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  TextInputProps,
  View,
  Image,
  useWindowDimensions,
} from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { SafeAreaView } from "react-native-safe-area-context";
import { colors, styles as s } from "../theme";
export function Screen({
  children,
  title,
  onBack,
  scrollEnabled = true,
  refreshing,
  onRefresh,
  right,
}: {
  children: React.ReactNode;
  title?: string;
  onBack?: () => void;
  scrollEnabled?: boolean;
  refreshing?: boolean;
  onRefresh?: () => void;
  right?: React.ReactNode;
}) {
  const { width, height, fontScale } = useWindowDimensions();
  const compact = width / fontScale < 360 || height < 420;
  return (
    <SafeAreaView style={s.screen}>
      <KeyboardAvoidingView
        style={s.grow}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {Boolean(title || onBack || right) && (
          <View
            style={[
              s.row,
              {
                paddingHorizontal: compact ? 10 : 18,
                paddingVertical: compact ? 6 : 12,
                gap: compact ? 8 : 14,
                borderBottomWidth: 1,
                borderColor: colors.border,
              },
            ]}
          >
            {onBack && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Назад"
                onPress={onBack}
                style={{ padding: 8, minWidth: 44, minHeight: 44, justifyContent: "center" }}
              >
                {compact ? <MaterialCommunityIcons accessible={false} name="chevron-left" size={28} color={colors.primary} /> : <Text style={{ fontSize: 17, color: colors.primary }}>
                  ‹ Назад
                </Text>}
              </Pressable>
            )}
            <Text
              numberOfLines={height < 420 ? 1 : 2}
              style={[s.text, s.grow, { fontWeight: "600" }]}
            >
              {title}
            </Text>
            {right}
          </View>
        )}
        <ScrollView
          scrollEnabled={scrollEnabled}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.content}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                enabled={scrollEnabled}
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={colors.primary}
              />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
export function Button({
  label,
  onPress,
  secondary = false,
  disabled = false,
  busy = false,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || busy}
      accessibilityState={{ disabled: disabled || busy, busy }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 50,
        maxWidth: "100%",
        paddingHorizontal: 18,
        paddingVertical: 13,
        borderRadius: 13,
        backgroundColor: secondary ? colors.warm : colors.primary,
        opacity: disabled || busy ? 0.5 : pressed ? 0.8 : 1,
        alignItems: "center",
        justifyContent: "center",
      })}
    >
      {busy ? (
        <ActivityIndicator color={secondary ? colors.primary : colors.bg} />
      ) : (
        <Text
          style={{
            fontSize: 16,
            fontWeight: "600",
            color: secondary ? colors.primary : colors.bg,
            textAlign: "center",
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}
export function Field({ label, inputRef, ...props }: TextInputProps & { label: string; inputRef?: React.Ref<React.ComponentRef<typeof TextInput>> }) {
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <TextInput
        keyboardAppearance="dark"
        ref={inputRef}
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        style={[
          s.input,
          props.multiline && { minHeight: 130, textAlignVertical: "top" },
        ]}
        {...props}
        testID={props.testID ?? `field:${label}`}
      />
    </View>
  );
}
export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <View style={[s.card, { paddingVertical: 30 }]}>
      <Text style={s.h2}>{title}</Text>
      <Text style={s.subtitle}>{body}</Text>
    </View>
  );
}
export function Row({
  title,
  body,
  onPress,
  icon = "›",
  compact,
}: {
  title: string;
  body?: string;
  onPress: () => void;
  icon?: string;
  compact?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={[compact ? {minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderColor: colors.border} : s.card, s.row]}
    >
      <View style={s.grow}>
        <Text style={[s.text, { fontWeight: "600" }]}>{title}</Text>
        {body ? <Text style={s.small}>{body}</Text> : null}
      </View>
      <Text style={{ fontSize: 24, color: colors.primary }}>{icon}</Text>
    </Pressable>
  );
}
export function Logo() {
  return (
    <Image
      accessibilityLabel="vspomin.ai — ВСПОМИНАЙ"
      source={require("../../assets/logo-dark.png")}
      resizeMode="contain"
      style={{ width: 230, height: 55, alignSelf: "flex-start", flexShrink:1 }}
    />
  );
}
export function ErrorText({ error }: { error: string }) {
  return error ? (
    <Text accessibilityRole="alert" style={s.error}>
      {error}
    </Text>
  ) : null;
}
export { message } from "../utils/errors";
export const years = (person: {
  birth_date?: string | null;
  death_date?: string | null;
}) =>
  [person.birth_date?.slice(0, 4), person.death_date?.slice(0, 4)]
    .filter(Boolean)
    .join(" — ");
