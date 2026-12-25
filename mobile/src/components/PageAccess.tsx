import React, { useEffect, useRef, useState } from "react";
import { Modal, Switch, Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { ApiError, type AccessRequest, type ChatMember, type MobileApi, type OwnershipTransfer, type SharedRole, type User } from "../api/client";
import { useSession } from "../auth/session";
import { colors, styles as s } from "../theme";
import { Button, ErrorText, Field, Row, Screen } from "./UI";

import { roles as sharedRoles } from "../utils/kin";

const roles = { ...sharedRoles, owner: "Владелец" };
function accessError(e: unknown) {
  if (e instanceof ApiError) {
    if (e.status === 0) return e.message;
    if (e.status === 403) return "Недостаточно прав. Проверьте подтверждение почты и обновите страницу.";
    if (e.status === 404 && e.message === "User not found") return "Аккаунт не найден. Проверьте адрес или попросите человека зарегистрироваться.";
    if (e.status === 422) return "Проверьте адрес электронной почты.";
    if (e.message.includes("already has access")) return "Доступ уже есть. Измените права в списке участников.";
    if (e.message.includes("register and verify")) return "Получателю нужно зарегистрироваться и подтвердить почту.";
    if ([400, 404, 409].includes(e.status)) return "Данные изменились. Обновите список и проверьте права.";
  }
  return "Не удалось выполнить действие. Проверьте соединение и обновите список.";
}

function useOperation() {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function run(action: () => Promise<void>, success: string) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
    } catch (e) {
      setError(accessError(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  const feedback = <>
    <ErrorText error={error} />
    {!!notice && <Text accessibilityLiveRegion="polite" style={[s.text, { color: colors.green }]}>{notice}</Text>}
  </>;
  return { busy, run, feedback, reset: () => { setError(""); setNotice(""); } };
}

type PageProps = { api: MobileApi; id: number; ownerId?: number; name: string; onChange: () => void };
export function PageAccess(props: PageProps) {
  const { user } = useSession();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  return <>
    <Row title="Управление доступом" body={props.ownerId === user.id ? "Участники, запросы и передача страницы" : "Участники и запросы"} onPress={() => setOpen(true)} />
    {open && <AccessPanel {...props} user={user} close={() => setOpen(false)} />}
  </>;
}

type Tab = "people" | "grant" | "transfer";
function AccessPanel({ api, id, ownerId, name, onChange, user, close }: PageProps & { user: User; close: () => void }) {
  const [tab, setTab] = useState<Tab>("people");
  const [members, setMembers] = useState<ChatMember[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [pending, setPending] = useState<OwnershipTransfer>();
  const [transferUnavailable, setTransferUnavailable] = useState(false);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<SharedRole>("viewer");
  const [keep, setKeep] = useState(true);
  const [confirm, setConfirm] = useState(false);
  const [revoking, setRevoking] = useState<number>();
  const [loaded, setLoaded] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [loadError, setLoadError] = useState("");
  const { busy, run, feedback, reset } = useOperation();
  const owner = user.id === ownerId;
  useEffect(() => {
    let active = true;
    // Older servers can still handle per-page access without the transfer inbox.
    Promise.all([api.chatMembers(id), api.accessRequests(id), owner ? api.ownershipTransfers().catch(() => null) : []])
      .then(([list, inbox, transfers]) => {
        if (!active) return;
        setMembers(list);
        setRequests(inbox);
        setTransferUnavailable(transfers === null);
        setPending(transfers?.find(t => t.memorial_id === id && t.status === "pending" && t.from_user_id === user.id));
        setLoaded(true);
      }).catch(e => { if (active) setLoadError(accessError(e)); });
    return () => { active = false; };
  }, [api, id, owner, user.id, refresh]);

  function navigate(next: Tab) {
    reset();
    setEmail("");
    setConfirm(false);
    setRevoking(undefined);
    setRole("viewer");
    setKeep(true);
    setTab(next);
  }
  function back() {
    if (busy) return;
    if (tab === "people") close();
    else navigate("people");
  }
  function updateMember(member: ChatMember) {
    setMembers(list => [member, ...list.filter(row => row.user_id !== member.user_id)]);
    onChange();
  }
  const address = email.trim().toLowerCase();
  const self = address === user.email.toLowerCase();
  const invalid = self || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address);
  return <Modal visible animationType="slide" onRequestClose={back}>
    <SafeAreaProvider style={s.screen}>
    <Screen key={tab} title="Управление доступом" onBack={back}>
      <Text style={s.h2}>{name}</Text>
      {!loaded && !loadError && <Text style={s.text}>Загружаем права…</Text>}
      <ErrorText error={loadError} />
      {tab === "people" && loaded && <>
        {feedback}
        <Button label="Открыть доступ" disabled={busy} onPress={() => navigate("grant")} />
        {owner && transferUnavailable && <ErrorText error="Не удалось проверить передачу владения. Обновите список." />}
        {owner && !transferUnavailable && (pending ? <View style={s.card}>
          <Text style={s.text}>Ожидаем согласия нового владельца</Text>
          <Text selectable style={s.text}>{pending.recipient_email}</Text>
          <Button secondary label="Отменить передачу" disabled={busy} onPress={() => void run(async () => {
            await api.respondToTransfer(pending.id, "cancel");
            setPending(undefined);
          }, "Передача отменена.")} />
        </View> : <Button secondary label="Передать владение" disabled={busy} onPress={() => navigate("transfer")} />)}
        <Text style={s.h2}>Запросы на доступ · {requests.length}</Text>
        {!requests.length && <Text style={s.small}>Новых запросов нет.</Text>}
        {requests.map(req => <View key={req.id} style={s.card}>
          <Text selectable style={s.text}>{req.user_email}</Text>
          <Text style={s.text}>{roles[req.requested_role]}</Text>
          {!!req.message && <Text style={s.subtitle}>{req.message}</Text>}
          {(["approve", "reject"] as const).map(decision => <Button key={decision} secondary={decision === "reject"}
            label={decision === "approve" ? "Одобрить запрос" : "Отклонить запрос"} disabled={busy}
            onPress={() => void run(async () => {
              const entry = await api.reviewAccess(id, req.id, decision);
              if (entry) updateMember(entry);
              setRequests(list => list.filter(row => row.id !== req.id));
            }, decision === "approve" ? "Доступ открыт." : "Запрос отклонён.")} />)}
        </View>)}
        <Text style={s.h2}>Кто имеет доступ</Text>
        {members.map(m => <View key={m.user_id} style={s.card}>
          <Text selectable style={s.text}>{m.user_email}</Text>
          <Text style={s.subtitle}>{roles[m.role]}</Text>
          {m.role !== "owner" && m.user_id !== user.id && (revoking === m.user_id ? <>
            <Text style={s.text}>Убрать участника со страницы?</Text>
            <Button label="Подтвердить отзыв" disabled={busy} onPress={() => void run(async () => {
              await api.revokeAccess(id, m.user_id);
              setMembers(list => list.filter(row => row.user_id !== m.user_id));
              setRevoking(undefined);
              onChange();
            }, "Доступ отозван.")} />
            <Button secondary label="Отмена" disabled={busy} onPress={() => setRevoking(undefined)} />
          </> : <>
            <Button secondary label={m.role === "viewer" ? "Разрешить редактирование" : "Оставить только просмотр"} disabled={busy}
              onPress={() => void run(async () => updateMember(await api.updateAccess(id, m.user_id, m.role === "viewer" ? "editor" : "viewer")), "Права изменены.")} />
            <Button secondary label="Отозвать доступ" disabled={busy} onPress={() => setRevoking(m.user_id)} />
          </>)}
        </View>)}
      </>}
      {tab === "people" && (loaded || !!loadError) && <Button secondary label="Обновить список" disabled={busy} onPress={() => {
        navigate("people"); setLoadError(""); setLoaded(false); setRefresh(value => value + 1);
      }} />}
      {tab !== "people" && <>
        <Text style={s.text}>{tab === "grant" ? "Доступ получит только указанный аккаунт. Страница не станет публичной." : "Новый владелец сможет управлять доступом и удалить страницу. Ему нужно подтвердить почту и принять приглашение в профиле."}</Text>
        <Field label={tab === "grant" ? "Почта участника" : "Почта нового владельца"} value={email} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" editable={!busy && !confirm} onChangeText={setEmail} />
        {self && <ErrorText error="Укажите почту другого человека." />}
        {tab === "grant" ? <>
          {(["viewer", "editor"] as const).map(value => <Button key={value} secondary={role !== value} disabled={busy}
            label={(role === value ? "✓ " : "") + roles[value]} onPress={() => setRole(value)} />)}
          <Text style={s.small}>{role === "viewer" ? "Участник сможет читать страницу и просматривать материалы." : "Участник сможет менять страницу, добавлять и редактировать материалы."}</Text>
          <Button label="Дать доступ" disabled={invalid} busy={busy} onPress={() => void run(async () => {
            updateMember(await api.grantAccess(id, address, role));
            navigate("people");
          }, "Доступ открыт для " + address)} />
        </> : <>
          <View style={s.row}>
            <Text style={[s.text, s.grow]}>Оставить мне права редактора</Text>
            <Switch accessibilityLabel="Оставить мне права редактора" value={keep} disabled={busy || confirm} onValueChange={setKeep} />
          </View>
          {confirm ? <>
            <Text style={s.text}>Передать страницу аккаунту {address}? После принятия приглашения вы {keep ? "останетесь редактором" : "потеряете доступ к закрытым материалам"}.</Text>
            <Button label="Подтвердить передачу" busy={busy} onPress={() => void run(async () => {
              setPending(await api.transferOwnership(id, address, keep));
              navigate("people");
            }, "Предложение отправлено. До принятия вы остаётесь владельцем.")} />
            <Button secondary label="Изменить данные" disabled={busy} onPress={() => setConfirm(false)} />
          </> : <Button label="Продолжить" disabled={invalid} onPress={() => setConfirm(true)} />}
        </>}
        {feedback}
      </>}
    </Screen>
    </SafeAreaProvider>
  </Modal>;
}
