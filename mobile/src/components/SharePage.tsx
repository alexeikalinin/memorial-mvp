import React, { useEffect, useState } from "react";
import { ActivityIndicator, Clipboard, Image, Platform, Share, Text, View } from "react-native";
import { router } from "expo-router";
import type { Memorial, MobileApi } from "../api/client";
import { colors, styles as s } from "../theme";
import { Button, ErrorText, message } from "./UI";

export function SharePage({ api, page }: { api: MobileApi; page: Memorial }) {
  const [result,setResult] = useState<{link:string; qr:string}>();
  const [error,setError] = useState("");
  const [copied,setCopied] = useState("");
  const [revision,retry] = useState(0);
  useEffect(()=>{
    let active = true;
    void api.sharePage(page.id).then(row=>{
      if(active) setResult(row);
    }).catch(e=>{ if(active) setError(message(e)); });
    return ()=>{ active = false; };
  },[api,page.id,revision]);
  async function send(link:string, copy:boolean) {
    setError(""); setCopied("");
    try {
      if(copy) {
        if(Platform.OS==="web") await navigator.clipboard.writeText(link);
        else Clipboard.setString(link);
        setCopied(link);
      } else {
        await Share.share({message:link});
      }
    } catch(e) {
      setError(message(e));
    }
  }
  return <>
    <View style={s.card}>
      <Text style={s.h2}>{page.name}</Text>
      <Text style={s.text}>{page.is_public
        ? "По ссылке можно посмотреть публичную страницу."
        : "Страница закрыта. Ссылка не передаёт права доступа."}</Text>
      <Text selectable style={s.text}>Номер мемориала · {page.id}</Text>
      <Button secondary label={copied===String(page.id)?"Номер скопирован":"Скопировать номер"} onPress={()=>void send(String(page.id),true)}/>
      {result ? <>
        <Image accessibilityLabel="QR-код мемориала" source={{uri:result.qr}}
          resizeMode="contain" style={{width:"100%",maxWidth:280,alignSelf:"center",aspectRatio:1}}/>
        <Text selectable style={s.subtitle}>{result.link}</Text>
        <Button label="Отправить ссылку" onPress={()=>void send(result.link,false)} />
        <Button secondary label={copied===result.link?"Ссылка скопирована":"Скопировать ссылку"} onPress={()=>void send(result.link,true)} />
        <Text style={s.small}>QR-код открывает ту же страницу. При смене настроек её адрес сохранится.</Text>
      </> : error ? <Button label="Повторить" onPress={()=>{setError("");retry(n=>n+1);}}/> : <ActivityIndicator color={colors.primary}/>}
      <ErrorText error={error} />
    </View>
    {page.current_user_role==="owner" && <Button secondary label="Кто увидит страницу" onPress={()=>router.push(`/kin?source=${page.id}&tab=settings`)} />}
  </>;
}
