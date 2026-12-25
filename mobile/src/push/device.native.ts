import { AndroidImportance, AndroidNotificationVisibility, IosAuthorizationStatus } from "expo-notifications";
import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as SecureStore from "expo-secure-store";
import * as Application from "expo-application";
import { randomUUID } from "expo-crypto";
import Constants from "expo-constants";
import type { MobileApi } from "../api/client";
import type { Binding } from "./target";

const key = "vspomin.push.v1";
type Environment = "development"|"production";
export async function binding(): Promise<Binding|null> {
  const text = await SecureStore.getItemAsync(key);
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    return /^[A-Za-z0-9_-]{32,128}$/.test(value?.installation) ? value : null;
  } catch {return null}
}

export async function environment(api: MobileApi): Promise<Environment|null> {
  if (Platform.OS === "ios") {
    let env = await Application.getIosPushNotificationServiceEnvironmentAsync();
    // App Store distribution strips embedded.mobileprovision. Only permit
    // this fallback for explicitly configured store builds.
    if(!env && Constants.expoConfig?.extra?.apnsMode==="production" &&
       await Application.getIosApplicationReleaseTypeAsync()===Application.ApplicationReleaseType.APP_STORE)env="production";
    if(!env)return null;
    const status = await api.pushStatus();
    return (env==="development"?status.ios_development:status.ios)?env:null;
  }
  if(Platform.OS!=="android" || Constants.expoConfig?.extra?.fcmConfigured!==true)return null;
  return (await api.pushStatus()).android?"production":null;
}

export async function allowed(prompt=false) {
  if (prompt && Platform.OS==="android") {
    await Notifications.setNotificationChannelAsync("vspomin",{
      name:"События мемориалов",
      importance:AndroidImportance.DEFAULT,
      lockscreenVisibility:AndroidNotificationVisibility.PRIVATE,
    });
  }
  let p=await Notifications.getPermissionsAsync();
  if(prompt && !p.granted && p.canAskAgain) p=await Notifications.requestPermissionsAsync();
  return p.granted || p.ios?.status===IosAuthorizationStatus.PROVISIONAL;
}

let epoch=0;
export async function connect(api:MobileApi,uid:number,env:Environment,token?:Notifications.DevicePushToken,enable=false){
  const generation=epoch,version=api.sessionVersion();
  const current=()=>generation===epoch && api.hasSession() && version===api.sessionVersion();
  const record=await binding();
  const base=api.getBaseUrl();
  const existing=record?.uid===uid && record.base===base ? record : null;
  if(!existing && !enable)return;
  if(!current())return;
  const activeToken = token ?? await Notifications.getDevicePushTokenAsync();
  if(!current() || activeToken.type!==Platform.OS || (activeToken.type!=="ios" && activeToken.type!=="android"))return;
  const installation=existing?.installation??randomUUID();
  const result=await api.enablePush({platform:activeToken.type,token:activeToken.data,environment:env,installation});
  if(!result?.ok)throw Error("Registration failed");
  if(!current()){
    if(version===api.sessionVersion())await api.disablePush(installation);
    return;
  }
  if(!existing) {
    try{
      await SecureStore.setItemAsync(key,JSON.stringify({uid,base,installation}));
    } catch(e) {
      if(version===api.sessionVersion())await api.disablePush(installation);
      throw e;
    }
  }
  return true;
}

export async function disconnect(api:MobileApi) {
  epoch++;
  const saved=await binding();
  if(!saved)return;
  try {
    if(api.hasSession() && saved.base===api.getBaseUrl())await api.disablePush(saved.installation);
  } finally {
    await SecureStore.deleteItemAsync(key);
    Notifications.clearLastNotificationResponse();
    await Notifications.dismissAllNotificationsAsync().catch(()=>{});
    // Rotate the transport token even if the network was down during logout.
    void Notifications.unregisterForNotificationsAsync().catch(()=>{});
  }
}
