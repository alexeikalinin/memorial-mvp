import React, { useState, useEffect } from "react";
import { ActivityIndicator, Linking, Text, View } from "react-native";
import { router } from "expo-router";
import { useSession } from "../auth/session";
import type { MobileApi } from "../api/client";
import { Button, Row, Screen, ErrorText, message } from "../components/UI";
import { styles as s, colors } from "../theme";
import plans from "../planCatalog.json";

type Usage = Awaited<ReturnType<MobileApi["usage"]>>;
export default function Account() {
  const {api,user,ready}=useSession();
  const [usage,setUsage]=useState<Usage>();
  const [revision,refresh]=useState(0);
  const [error,setError]=useState("");
  const [loading,setLoading]=useState(true);
  const [catalog,setCatalog]=useState(false);
  const [joining,setJoining]=useState(false);
  const [joined,setJoined]=useState(false);
  const [waitError,setWaitError]=useState("");
  useEffect(()=>{
    if(!user){if(ready)router.replace("/");return;}
    let active=true;

    void api.usage().then(v=>{if(active)setUsage(v);}).catch(e=>{if(active)setError(message(e));})
      .finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[api,user,ready,revision]);
  async function join() {
    if(!user||joining)return;
    setJoining(true);setWaitError("");
    try { await api.joinWaitlist(user.email);setJoined(true); }
    catch(e){ setWaitError(message(e)); }
    finally{ setJoining(false); }
  }
  if(!user)return null;
  return <Screen title="Аккаунт и данные" onBack={()=>router.back()} onRefresh={()=>{setLoading(true);setError("");refresh(r=>r+1);}} refreshing={loading}>
    <View style={s.card}>
      <Text style={s.h2}>{user.full_name||user.username}</Text>
      <Text style={s.text} selectable>{user.email}</Text>
      {user.email_verified!==undefined&&<Text style={s.small}>{user.email_verified?"Почта подтверждена":"Почта не подтверждена"}</Text>}
    </View>
    {loading?<ActivityIndicator color={colors.primary}/>:error?<><ErrorText error={error}/><Button label="Повторить" onPress={()=>{setLoading(true);setError("");refresh(r=>r+1);}}/></>:usage&&
      <View style={s.card}>
        <Text style={s.label}>Ваш тариф</Text>
        <Text style={s.h2}>{usage.plan==="free"?"Бесплатный":usage.plan}</Text>
        {!!usage.plan_expires_at&&<Text style={s.text}>Действует до {new Date(usage.plan_expires_at).toLocaleDateString("ru-RU")}</Text>}
        <Text style={s.text}>Ответы мемориала за месяц · {usage.chat_messages_used}{usage.chat_messages_limit==null?" · без лимита":" из "+usage.chat_messages_limit}</Text>
        <Text style={s.small}>Лимит общий для всех страниц аккаунта.</Text>
      </View>}
    <Row compact title="Изменить пароль" onPress={()=>void Linking.openURL(api.websiteUrl("/forgot-password")).catch(e=>setError(message(e)))}/>
    <Row compact title="Способы входа и архив на сайте" body="Привязать Google или Яндекс ID, скачать архив. Войдите в тот же аккаунт." onPress={()=>void Linking.openURL(api.websiteUrl("/?profile=account")).catch(e=>setError(message(e)))}/>
    <Row title="Тарифы" body="Условия и заявка без оплаты" icon={catalog?"−":"+"} onPress={()=>setCatalog(!catalog)}/>
    {catalog&&<>
      {plans.map(plan=><View key={plan.name} style={s.card}>
        <Text style={s.h2}>{plan.name} · ${plan.price} в год</Text>
        <Text style={s.text}>Страниц — до {plan.pages} · Архив — {plan.storage} ГБ</Text>
        <Text style={s.text}>{plan.text} текстовых ответов и около {plan.voice} мин озвучивания в месяц</Text>
        <Text style={s.text}>Копий голоса — до {plan.clones}</Text>
      </View>)}
      <Text style={s.subtitle}>Lifetime обсуждается индивидуально. Новые тарифы готовятся к запуску. Оплата пока недоступна.</Text>
      <ErrorText error={waitError}/>
      {joined ? <Text style={s.text}>Вы в списке ожидания. Напишем на {user.email}.</Text> :
        <><Text style={s.small}>Нажав кнопку, вы соглашаетесь получить уведомление о запуске на {user.email}.</Text>
        <Button label="Уведомить о запуске" busy={joining} onPress={()=>void join()}/></>}
    </>}
    <Row title="Удалить аккаунт" body="Страницы, данные и файлы" onPress={()=>router.push("/delete-account")}/>
  </Screen>;
}
