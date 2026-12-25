import React, { useState, useEffect } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "../auth/session";
import { Button, Field, Screen, ErrorText, message } from "../components/UI";
import { styles as s, colors } from "../theme";

export default function DeleteAccount() {
  const {api,user,ready,logout}=useSession();
  const [email,setEmail]=useState("");
  const [confirmation,setConfirmation]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  useEffect(()=>{if(ready&&!user)router.replace("/");},[user,ready]);
  const valid=!!user&&user.email.toLowerCase()===email.trim().toLowerCase()&&confirmation.trim()==="УДАЛИТЬ";
  async function remove() {
    if(!user||busy||!valid)return;
    setBusy(true);setError("");
    try {
      await api.deleteAccount(email.trim(),confirmation.trim());
      await logout();
    } catch(e){
      setError(message(e));setBusy(false);
    }
  }
  if(!user)return null;
  return <Screen title="Удаление аккаунта" onBack={busy?undefined:()=>router.back()}>
    <View style={[s.card,{borderColor:colors.danger}]}>
      <Text style={[s.h2,{color:colors.danger}]}>Это действие необратимо</Text>
      <Text style={s.text}>Вы потеряете аккаунт, принадлежащие вам мемориалы и их материалы. Близкие тоже потеряют доступ к этим страницам.</Text>
      <Text style={s.text}>Чтобы сохранить мемориал, передайте его другому владельцу и дождитесь принятия до удаления аккаунта.</Text>
    </View>
    <Text style={s.subtitle}>Аккаунт {user.email}</Text>
    <Field label="Введите почту аккаунта" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} editable={!busy}/>
    <Field label="Напишите УДАЛИТЬ" value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} editable={!busy}/>
    <ErrorText error={error}/>
    <Button label="Вернуться в профиль" disabled={busy} onPress={()=>router.dismissTo("/profile")}/>
    <Button secondary label="Удалить аккаунт навсегда" disabled={!valid} busy={busy} onPress={()=>void remove()}/>
  </Screen>;
}
