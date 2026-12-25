import React, { useCallback, useState, useRef } from "react";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { Text, ActivityIndicator } from "react-native";
import { useSession } from "../auth/session";
import { AuthScreen } from "../screens/AuthScreen";
import { Button, Screen, ErrorText, message } from "../components/UI";
import { Bell } from "../components/Hub";
import { Choices, KinSearch } from "../components/KinSearch";
import { KinRequestCard } from "../components/KinRequests";
import { KinVisibility } from "../components/KinSettings";
import { CenterCard } from "../components/CenterCard";
import type { KinPerson, KinRequest, CenterItem } from "../utils/kin";
import { styles as s, colors } from "../theme";

const tabs = {
  name: "Поиск",
  inbox: "Входящие",
  outbox: "Исходящие",
  settings: "Видимость",
};
type Tab = keyof typeof tabs;
export default function Kin() {
  const session = useSession();
  if (!session.ready) return null;
  if (!session.user)
    return (
      <AuthScreen api={session.api} onAuthenticated={session.authenticated} />
    );
  return <Directory key={session.user.id} />;
}
function Directory() {
  const { api, user } = useSession();
  const params = useLocalSearchParams<{ source?: string; tab?: string; ref?:string;kind?:string }>();
  const [tab, setTab] = useState<Tab>(
    params.tab === "inbox" ? "inbox" : params.tab === "settings"
      ? "settings"
      : params.tab === "outbox"
          ? "outbox"
          : "name",
  );
  const [center,setCenter] = useState<CenterItem[]>([]);
  const [accessible, setAccessible] = useState<Set<number>>(new Set());
  const [sourceId, setSourceId] = useState(Number(params.source));
  const [pages, setPages] = useState<KinPerson[]>([]),
    [requests, setRequests] = useState<KinRequest[]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const generation = useRef(0);
  const refresh = useCallback(() => {
    if (!user) return;
    const active = ++generation.current;
    setBusy(true);
    setError("");
    void Promise.all([api.listMemorials(user), api.kinRequests(),api.center()])
      .then(([album, rows, all]) => {
        if (active !== generation.current) return;
        setPages(
          album.filter(
            (p) =>
              p.current_user_role === "owner" &&
              (p.owner_id == null || p.owner_id === user.id),
          ),
        );
        setAccessible(new Set(album.map((page) => page.id)));
        setCenter(all.filter(row=>row.kind!=="kin"));
        setRequests(rows);
      })
      .catch((e) => {
        if (active === generation.current) setError(message(e));
      })
      .finally(() => {
        if (active === generation.current) setBusy(false);
      });
    return () => {
      generation.current++;
    };
  }, [api, user]);
  useFocusEffect(refresh);
  const source = pages.find((p) => p.id === sourceId);
  const settings = source ?? (params.source ? undefined : pages[0]);
  const inbox = center.filter(row=>row.incoming).length + requests.filter(
    (row) => row.incoming && row.status === "pending",
  ).length;
  const pending = new Set(
    requests
      .filter((r) => !r.incoming && r.status === "pending" && r.role)
      .map((r) => r.target.id),
  );
  const focus=Number(params.ref);
  const fresh = center.filter(row=>row.incoming===(tab==="inbox")&&(!focus||tab!=="inbox"||(params.kind===row.kind&&row.id===focus))).sort((a,b)=>Number(b.id===focus)-Number(a.id===focus));
  const list = requests.filter((row) => row.incoming === (tab === "inbox")&&(!focus||tab!=="inbox"||(params.kind==="kin"&&row.id===focus)))
    .sort((a,b)=>Number(b.id===focus)-Number(a.id===focus)||Number(b.status==="pending")-Number(a.status==="pending"));
  return (
    <Screen
      right={<Bell/>}
      title={tab==="inbox"||tab==="outbox"?"Центр обращений":tab==="settings"?"Приватность":"Найти мемориал"}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onRefresh={refresh}
      refreshing={busy}
    >
      {tab!=="settings"&&<Choices
        label="Найти мемориал или посмотреть заявки"
        options={(Object.keys(tabs) as Tab[]).filter(key=>key!=="settings").map((k) => [
          k,
          tabs[k] + (k === "inbox" && inbox ? " · " + inbox : ""),
        ])}
        value={tab}
        onSelect={(t) => {
          setTab(t);
          if (t === "inbox" || t === "outbox") refresh();
        }}
      />}
      {busy ? (
        <ActivityIndicator color={colors.primary} />
      ) : error ? (
        <>
          <ErrorText error={error} />
          <Button label="Повторить" onPress={refresh} />
        </>
      ) : tab === "settings" ? (
        settings ? (
          <>
            {!params.source && pages.length > 1 && (
              <Choices
                label="Страница"
                value={settings.id}
                options={pages.map((p) => [p.id, p.name])}
                onSelect={setSourceId}
              />
            )}
            <KinVisibility key={settings.id} api={api} page={settings} />
          </>
        ) : (
          <Text style={s.text}>
            Изменять видимость может владелец страницы.
          </Text>
        )
      ) : tab === "name" ? (
        <KinSearch
          key={tab}
          api={api}
          accessible={accessible}
          source={source}
          pages={pages}
        />
      ) : (list.length||fresh.length) ? <>
        {fresh.map(item=><CenterCard key={item.kind+"-"+item.id} item={item} api={api} reload={refresh}/>)}
        {list.map((row) => (
          <KinRequestCard
            api={api}
            row={row}
            accessible={accessible}
            pending={pending}
            reload={refresh}
            key={row.id}
          />
        ))}
      </> : (
        <Text style={s.text}>Здесь пока нет заявок.</Text>
      )}
    </Screen>
  );
}
