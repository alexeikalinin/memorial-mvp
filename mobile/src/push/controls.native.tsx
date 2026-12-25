import React,{useEffect,useState} from "react";
import {AppState,Linking,Text,View} from "react-native";
import {router} from "expo-router";
import * as Notifications from "expo-notifications";
import {useSession} from "../auth/session";
import type {MobileApi} from "../api/client";
import {Button,ErrorText} from "../components/UI";
import {styles as s} from "../theme";
import {binding,connect,disconnect,environment,allowed} from "./device.native";
import {eventId,target} from "./target";

// The bell already handles foreground events. Keep sensitive information
// out of native banners and let APNs/FCM deliver background alerts.
Notifications.setNotificationHandler({
  handleNotification:async()=>({shouldShowBanner:false,shouldShowList:false,shouldPlaySound:false,shouldSetBadge:false}),
});

export function PushObserver(){
  const {ready,user,api,error}=useSession();
  useEffect(()=>{
    if(!ready || error)return;
    if(!user){
      Notifications.clearLastNotificationResponse();
      void disconnect(api).catch(()=>{});
      return;
    }
    let active=true, last="", sequence=0;
    const version=api.sessionVersion();
    const current=()=>active && api.hasSession() && version===api.sessionVersion();
    async function refresh(token?:Notifications.DevicePushToken){
      const saved=await binding();
      if(!current() || !saved)return;
      if(saved.uid!==user!.id || saved.base!==api.getBaseUrl() || !(await allowed())){
        if(current())await disconnect(api);
        return;
      }
      const env=await environment(api);
      if(env && current())await connect(api,user!.id,env,token);
    }
    async function open(response:Notifications.NotificationResponse){
      const request=response.notification.request;
      if(!current() || response.actionIdentifier!==Notifications.DEFAULT_ACTION_IDENTIFIER)return;
      const id=eventId(request.content.data,await binding(),user!.id,api.getBaseUrl());
      if(!current() || !id || last===request.identifier+id)return;
      last=request.identifier+id;
      const run=++sequence;
      Notifications.clearLastNotificationResponse();
      try{
        const result=await api.notifications();
        if(!current() || sequence!==run)return;
        const item=result.items.find(row=>row.id===id);
        if(item&&!item.read)void api.markRead([id]).catch(()=>{});
        router.push(target(item));
      }catch{
        if(current()&&sequence===run)router.push("/notifications");
      }
    }
    const tap=Notifications.addNotificationResponseReceivedListener(r=>void open(r).catch(()=>{}));
    const launch=Notifications.getLastNotificationResponse();
    if(launch)void open(launch).catch(()=>{});
    const rotation=Notifications.addPushTokenListener(t=>void refresh(t).catch(()=>{}));
    const foreground=AppState.addEventListener("change",state=>{
      if(state==="active")void refresh().catch(()=>{});
    });
    void refresh().catch(()=>{});
    return ()=>{active=false;tap.remove();rotation.remove();foreground.remove()};
  },[ready,error,user,api]);
  return null;
}

export function PushSettings({api,uid}:{api:MobileApi;uid:number}){
  const [state,set]=useState<"waiting"|"on"|"off"|"blocked"|"unsupported"|"failed">("waiting");
  const [busy,work]=useState(false),[error,fail]=useState(""),[retry,reload]=useState(0);
  useEffect(()=>{
    let active=true;
    async function check(){
      const saved=await binding();
      const on=saved?.uid===uid && saved.base===api.getBaseUrl() && await allowed();
      const env=on?null:await environment(api);
      if(active)set(on?"on":env?"off":"unsupported");
    }
    const run=()=>void check().catch(()=>{if(active)set("failed")});
    run();
    const listener=AppState.addEventListener("change",next=>{if(next==="active")run()});
    return ()=>{active=false;listener.remove()};
  },[api,uid,retry]);
  async function toggle(){
    if(busy)return;
    work(true);fail("");
    const version=api.sessionVersion();
    try{
      if(state==="on"){await disconnect(api);set("off");return}
      if(state==="blocked"){await Linking.openSettings();return}
      const env=await environment(api);
      if(!env){set("unsupported");return}
      if(!(await allowed(true))){set("blocked");return}
      if(version===api.sessionVersion()&&await connect(api,uid,env,undefined,true))set("on");
    }catch{
      fail("Не удалось обновить доставку. Проверьте подключение и повторите.");
      reload(n=>n+1);
    }finally{work(false)}
  }
  return <View style={s.card}>
    <Text style={s.h2}>На этом телефоне</Text>
    <Text style={s.small}>{state==="unsupported"?"В этой сборке push-уведомления пока недоступны. Все события остаются в колокольчике.":
      state==="blocked"?"Разрешите уведомления в настройках телефона и включите доставку здесь.":
      state==="failed"?"Не удалось проверить доступность уведомлений.":state==="waiting"?"Проверяем доступность…":
      state==="on"?"Уведомления включены. Нажмите на сообщение, чтобы открыть событие.":
      "Получайте уведомления, даже когда приложение закрыто. Подробности будут видны только после входа."}</Text>
    <ErrorText error={error}/>
    {state!=="unsupported"&&state!=="waiting"&&<Button secondary={state==="on"} busy={busy}
      label={state==="on"?"Отключить уведомления":state==="blocked"?"Настройки телефона":state==="failed"?"Повторить":"Включить уведомления"}
      onPress={()=>state==="failed"?reload(n=>n+1):void toggle()}/>}
  </View>
}
