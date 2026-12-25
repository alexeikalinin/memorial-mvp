import React from "react";
import { ActivityIndicator, Image, Pressable, StyleSheet, Text, View } from "react-native";

type Props = {
  provider: "Google" | "Яндекс";
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
};

export function ProviderButton({provider, busy, disabled, onPress}: Props) {
  const label = provider === "Google" ? "Продолжить с Google" : "Продолжить с Яндекс ID";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (pressed || (disabled && !busy)) && styles.dim]}
    >
      {busy ? (
        <ActivityIndicator color="#fff" size="small" />
      ) : provider === "Google" ? (
        // https://developers.google.com/static/identity/images/g-logo.png
        <Image source={require("../../assets/google-g.png")} resizeMode="contain" style={styles.icon} />
      ) : (
        <View style={[styles.icon, styles.yandex]}>
          <Text allowFontScaling={false} style={styles.letter}>Я</Text>
        </View>
      )}
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 100,
    backgroundColor: "#000", flexDirection: "row", justifyContent: "center", alignItems: "center", gap: 10,
  },
  icon: { width: 24, height: 24 },
  yandex: { backgroundColor: "#fc3f1d", borderRadius: 12, alignItems: "center", justifyContent: "center" },
  letter: { color: "#fff", fontSize: 18, lineHeight: 22, fontWeight: "600", includeFontPadding: false },
  label: { color: "#fff", fontSize: 16, fontWeight: "600", textAlign: "center", flexShrink: 1 },
  dim: { opacity: 0.65 },
});
