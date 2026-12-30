import React from "react";
import { router, Redirect, useLocalSearchParams } from "expo-router";
import { useSession } from "../auth/session";
import { AuthScreen } from "../screens/AuthScreen";
import { Screen } from "../components/UI";
import { RelativeChooser } from "../components/RelativeChooser";
import { relationships, type KinRelation } from "../utils/kin";

/** Keep previously shared routes and old push links working. A tree picker keeps its starting page. */
export default function Kin() {
  const params = useLocalSearchParams<{source?:string;tab?:string;relation?:string;kind?:string;ref?:string}>();
  const {user,ready,api,authenticated}=useSession();
  const id=Number(params.source);
  const relation=Object.keys(relationships).find(key=>key===params.relation) as KinRelation | undefined;
  if (!ready) return null;
  if (!user) return <AuthScreen api={api} onAuthenticated={authenticated}/>;
  if (params.tab==="inbox"||params.tab==="outbox"||params.tab==="requests") {
    return <Redirect href={{pathname:"/notifications",params:{...params,tab:params.tab==="outbox"?"outbox":"inbox"}}}/>;
  }
  if (!Number.isSafeInteger(id) || id<1) return <Redirect href="/?scope=public"/>;
  if (params.tab==="settings") return <Redirect href={`/m/${id}?tab=access`}/>;
  const back=()=>router.canGoBack()?router.back():router.replace(`/m/${id}`);
  return <Screen title="Выбрать родственника" onBack={back}>
    <RelativeChooser id={id} relation={relation} key={user.id+":"+id} onDone={back}/>
  </Screen>;
}
