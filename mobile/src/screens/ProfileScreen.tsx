import React, { useState } from "react";
import { Alert, Platform, Text } from "react-native";
import { router } from "expo-router";
import type { User } from "../api/client";
import { FamilyCinema } from "../components/FirstAlbum";
import { Button, Row, Screen } from "../components/UI";
import { styles as s } from "../theme";

export function ProfileScreen({user,onLogout,onCreate,onBack}: {
  user: User; onLogout: () => void; onCreate: () => void; onBack: () => void;
}) {
  const [cinema, setCinema] = useState(false);
  return (
    <Screen title="Профиль" onBack={onBack}>
      <Text style={s.title}>{user.full_name || user.username}</Text>
      <Text style={s.subtitle}>{user.email}</Text>
      <Row title="Центр обращений" body="Заявки, приглашения и воспоминания" onPress={()=>router.push("/kin?tab=inbox")}/>
      <Row title="Приватность" body="Кто видит страницы и может обратиться" onPress={()=>router.push("/kin?tab=settings")}/>
      <Row title="Аккаунт и подписка" body="Тариф, лимиты и удаление аккаунта" onPress={()=>router.push("/account")}/>
      <Row title="Помощь" body="Ответы на частые вопросы" onPress={()=>router.push("/help")}/>
      <Row title="Семейное кино" body="Посмотреть знакомство с сервисом" onPress={() => setCinema(true)} />
      {cinema && <FamilyCinema onClose={() => setCinema(false)} onCreate={onCreate} />}
      <Button secondary label="Выйти из аккаунта" onPress={() =>
        Platform.OS === "web" ? onLogout() : Alert.alert(
          "Выйти из аккаунта?", "Несохранённые черновики будут закрыты.",
          [{text:"Отмена",style:"cancel"},{text:"Выйти",onPress:onLogout}])}/>
    </Screen>
  );
}
