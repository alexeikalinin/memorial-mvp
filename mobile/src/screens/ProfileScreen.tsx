import React from "react";
import { Alert, Platform, Text, View } from "react-native";
import { router } from "expo-router";
import type { User } from "../api/client";
import { Bell } from "../components/Hub";
import { Button, Row, Screen } from "../components/UI";
import { styles as s } from "../theme";

export function ProfileScreen({user,onLogout,onBack}: {
  user: User; onLogout: () => void; onBack: () => void;
}) {
  return (
    <Screen title="Профиль" right={<Bell/>} onBack={onBack}>
      <View>
        <Text style={s.h2}>{user.full_name || user.username}</Text>
        <Text style={s.subtitle} selectable>{user.email}</Text>
      </View>
      <View>
        <Row compact title="Аккаунт и данные" onPress={()=>router.push("/account")}/>
        <Row compact title="Уведомления и даты" onPress={()=>router.push("/dates")}/>
        <Row compact title="Помощь" onPress={()=>router.push("/help")}/>
      </View>
      <Button secondary label="Выйти из аккаунта" onPress={() =>
        Platform.OS === "web" ? onLogout() : Alert.alert(
          "Выйти из аккаунта?", "Несохранённые черновики будут закрыты.",
          [{text:"Отмена",style:"cancel"},{text:"Выйти",onPress:onLogout}])}/>
    </Screen>
  );
}
