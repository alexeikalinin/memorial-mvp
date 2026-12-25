import React, { useRef, useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import Icon from "@expo/vector-icons/MaterialCommunityIcons";
import { changeDatePart, dateParts } from "../utils/personDates";
import { colors, styles as s } from "../theme";

const segments = [["день","ДД"], ["месяц","ММ"], ["год","ГГГГ"]];

export function DateField({label, value, onChangeText, editable = true}: {
  label: string; value: string; onChangeText: (value: string) => void; editable?: boolean;
}) {
  const refs = useRef<(React.ComponentRef<typeof TextInput> | null)[]>([]);
  const [focused, setFocused] = useState<number | null>(null);
  const parts = dateParts(value);
  const title = label.split(" · ")[0];
  return (
    <View>
      <Text style={s.label}>{label}</Text>
      <View style={styles.row}>
        {segments.map(([name, placeholder], i) => (
          <React.Fragment key={name}>
            {i > 0 && <Text style={styles.dot}>.</Text>}
            <TextInput
              ref={input => { refs.current[i] = input; }}
              accessibilityLabel={title + ", " + name}
              testID={"field:" + label + (i ? ":" + name : "")}
              placeholder={placeholder} placeholderTextColor={colors.muted}
              keyboardAppearance="dark" keyboardType="number-pad" inputMode="numeric"
              autoComplete="off" autoCorrect={false} selectTextOnFocus={!!parts[i]} editable={editable}
              maxFontSizeMultiplier={1.6}
              returnKeyType={i === 2 ? "done" : "next"}
              submitBehavior={i === 2 ? "blurAndSubmit" : "submit"}
              onSubmitEditing={() => refs.current[i+1]?.focus()}
              onKeyPress={({nativeEvent:e}) => {
                if (e.key === "Backspace" && !parts[i]) refs.current[i-1]?.focus();
              }}
              onFocus={() => setFocused(i)}
              onBlur={() => setFocused(current => current === i ? null : current)}
              style={[styles.input, i === 2 && {flex:1.6}, focused === i && {borderColor:colors.primary}]}
              value={parts[i]}
              onChangeText={raw => {
                const next = changeDatePart(value, i, raw);
                onChangeText(next.value);
                if (next.advance) refs.current[i+1]?.focus();
              }}
            />
          </React.Fragment>
        ))}
        <Pressable accessibilityRole="button" accessibilityLabel={"Очистить поле «" + title + "»"}
          disabled={!value || !editable} style={styles.clear} onPress={() => onChangeText("")}>
          {!!value && <Icon accessible={false} name="close-circle-outline" size={24} color={colors.primary} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection:"row", alignItems:"center", maxWidth:430},
  input: {...s.input, flex:1, minWidth:0, paddingHorizontal:2, textAlign:"center", fontVariant:["tabular-nums"]},
  dot: {fontSize:22, width:12, color:colors.muted, textAlign:"center"},
  clear: {width:44, minHeight:48, alignItems:"center", justifyContent:"center"},
});
