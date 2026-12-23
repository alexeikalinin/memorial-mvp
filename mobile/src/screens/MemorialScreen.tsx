import { memorialActions } from "../utils/memorialActions";
import { personDates } from "../utils/personDates";
import { GenderSelect } from "../components/GenderSelect";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  Linking,
  Share,
  Text,
  View,
  Switch,
  BackHandler,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as ImagePicker from "expo-image-picker";
import * as DocumentPicker from "expo-document-picker";
import type {
  MobileApi,
  Memorial,
  Memory,
  TimelineItem,
  SavedAnswer,
} from "../api/client";
import {
  Button,
  Empty,
  ErrorText,
  Field,
  Row,
  Screen,
  message,
} from "../components/UI";
import { MemoryComposer } from "../components/MemoryComposer";
import { PublicMemoryComposer } from "../components/PublicMemoryComposer";
import { Relatives } from "../components/Relatives";
import { FirstSteps } from "../components/FirstSteps";
import { SceneGallery } from "../components/SceneGallery";
import { MemorialCover } from "../components/MemorialCover";
import { AudioPlayer, MediaItem } from "../components/MediaPlayers";
import { FeaturedAnswers } from "../components/FeaturedAnswers";
import { ChatRelations } from "../components/ChatRelations";
import { ChatPanel } from "../components/ChatPanel";
import { styles as s, colors } from "../theme";
type Section =
  | "overview"
  | "share"
  | "memories"
  | "materials"
  | "chat"
  | "relatives"
  | "timeline"
  | "manage";
const labels: Record<Section, string> = {
  overview: "Страница близкого",
  share: "Поделиться",
  memories: "Воспоминания",
  materials: "Материалы",
  chat: "Разговор",
  relatives: "Родные",
  timeline: "История жизни",
  manage: "Управление",
};
function MemorialContent({
  api,
  id,
  onBack,
  onOpen,
  welcome = false,
  startInMemories = false,
}: {
  welcome?: boolean;
  startInMemories?: boolean;
  api: MobileApi;
  id: number;
  onBack: () => void;
  onOpen: (id: number) => void;
}) {
  const [person, setPerson] = useState<Memorial | null>(null),
    [section, setSection] = useState<Section>("overview"),
    [step, setStep] = useState(welcome ? 1 : 0),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(""),
    [compose, setCompose] = useState(false),
    [editingMemory, setEditingMemory] = useState<Memory|null>(null),
    [deleteMemoryId, setDeleteMemoryId] = useState<number|null>(null),
    [sectionLoading, setSectionLoading] = useState(false),
    [uploading, setUploading] = useState(false),
    [familyList, setFamilyList] = useState(false),
    [familyRevision, setFamilyRevision] = useState(0),
    [branches, setBranches] = useState<Pick<Memorial, "id" | "name">[]>([]),
    [timeline, setTimeline] = useState<TimelineItem[]>([]),
    [pending, setPending] = useState<Memory[]>([]),
    [editName, setEditName] = useState(""),
    [editDescription, setEditDescription] = useState(""),
    [editBirth, setEditBirth] = useState(""),
    [editDeath, setEditDeath] = useState(""),
    [editGender, setEditGender] = useState<"male"|"female"|null>(null),
    [editMaiden, setEditMaiden] = useState(""),
    [saving, setSaving] = useState(false),
    [inviteChat, setInviteChat] = useState(false),
    [lastInvite, setLastInvite] = useState<{token: string; url: string} | null>(null),
    [savedAnswers, setSavedAnswers] = useState<SavedAnswer[]>([]),
    [audioMemoryId, setAudioMemoryId] = useState<number | null>(null);
  const generation = useRef(0);
  const sectionRequest = useRef(0);
  const editDirty = useRef(false);
  const pendingShortcut = useRef(startInMemories);
  const openSection = useCallback(async (next: Section, owner: boolean) => {
    const request=++sectionRequest.current;
    setSection(next);setError("");setSectionLoading(true);
    try {
      if(next==="relatives") setFamilyRevision(value => value + 1);
      if(next==="timeline"){const data=await api.getTimeline(id);if(request===sectionRequest.current)setTimeline(data)}
      if((next==="manage"||next==="memories")&&owner){const data=await api.getPendingMemories(id);if(request===sectionRequest.current)setPending(data)}
    }catch(e){if(request===sectionRequest.current)setError(message(e))}
    finally{if(request===sectionRequest.current)setSectionLoading(false)}
  }, [api, id]);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    try {
      const result = await api.getMemorial(id);
      if (request !== generation.current) return;
      setPerson(result);
      if (pendingShortcut.current) {
        pendingShortcut.current = false;
        if (result.current_user_role) void openSection("memories", result.current_user_role === "owner");
      }
      if (result.current_user_role === "owner" || result.current_user_role === "editor") {
        // The list endpoint includes private recording permissions, unlike the overview.
        void api.listMemories(id).then(memories => {
          if (request === generation.current) setPerson(current => current ? { ...current, memories } : current);
        }).catch(() => { if (request === generation.current) setError("Не удалось обновить записи. Потяните страницу вниз, чтобы повторить."); });
      }
      if (!editDirty.current) {
        setEditName(result.name);
        setEditDescription(result.description || "");
        setEditBirth(result.birth_date?.slice(0,10) || "");
        setEditDeath(result.death_date?.slice(0,10) || "");
        setEditGender(result.gender || null);
        setEditMaiden(result.maiden_name || "");
      }
      setError("");
    } catch (e) {
      if (request === generation.current) setError(message(e));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [api, id, openSection]);
  useFocusEffect(
    useCallback(() => {
      void load();
      const sub = AppState.addEventListener("change", (state) => {
        if (state === "active") void load();
      });
      return () => {
        generation.current++;
        sub.remove();
      };
    }, [load]),
  );
  const leaveStory=useRef<(() => void) | null>(null);
  const back = useCallback(() => {
    if(compose && leaveStory.current){leaveStory.current();return}
    if (section === "relatives" && branches.length) setBranches(path => path.slice(0, -1));
    else if (compose) setCompose(false);
    else if (section !== "overview") setSection("overview");
    else onBack();
  }, [compose, section, onBack, branches.length]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (section === "overview" && !compose) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [back, section, compose]);
  const open = (next: Section) => openSection(next, person?.current_user_role === "owner");
  const upload = async (kind: "photos" | "file") => {
    setError("");
    try {
      let files: {
        uri: string;
        name: string;
        mimeType?: string;
        file?: Blob;
      }[] = [];
      if (kind === "photos") {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images", "videos"],
          allowsMultipleSelection: true,
          quality: 0.9,
        });
        if (result.canceled) return;
        files = result.assets.map((asset) => ({
          uri: asset.uri,
          name:
            asset.fileName ||
            `photo-${Date.now()}.${asset.type === "video" ? "mp4" : "jpg"}`,
          mimeType: asset.mimeType,
          file: asset.file,
        }));
      } else {
        const result = await DocumentPicker.getDocumentAsync({
          type: ["audio/*", "image/*", "video/*"],
          multiple: true,
          copyToCacheDirectory: true,
        });
        if (result.canceled) return;
        files = result.assets.map((asset) => ({
          uri: asset.uri,
          name: asset.name,
          mimeType: asset.mimeType,
          file: asset.file,
        }));
      }
      setUploading(true);
      for (const file of files) await api.uploadMedia(id, file);
      await load();
      setSection("materials");
    } catch (e) {
      await load();
      setError(message(e));
    } finally {
      setUploading(false);
    }
  };
  const { width, fontScale } = useWindowDimensions();
  const compactHeader = width < 360 || fontScale > 1.15;
  const canRead = !!person?.current_user_role;
  const actions = memorialActions(person);
  const canEdit = actions.edit;
  const save = async () => {
    setSaving(true);
    setError("");
    try {
      await api.updateMemorial(id, {
        name: editName.trim(),
        description: editDescription.trim(),
        gender: editGender,
        maiden_name: editGender === "female" ? editMaiden.trim() || null : null,
        ...personDates(editBirth, editDeath),
      });
      editDirty.current = false;
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };
  const moderate = async (memoryId: number, approve: boolean) => {
    try {
      setSaving(true);
      if (approve) await api.approveMemory(id, memoryId);
      else await api.rejectMemory(id, memoryId);
      setPending(await api.getPendingMemories(id));
      await load();
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };
  const sharePage = async () => {
    if (!actions.publicLink || saving) return;
    try {
      setSaving(true);
      setError("");
      await Share.share({ message: api.publicPageUrl(id) });
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };
  const invite = async () => {
    if (!actions.invite || saving) return;
    setError("");
    try {
      setSaving(true);
      const result = await api.invite(id, inviteChat);
      const url = api.websiteUrl(`/contribute/${result.token}`);
      setLastInvite({token: result.token, url});
      await Share.share({ message: url });
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  };
  const shareButton = section === "overview" && actions.share
    ? <Button secondary label="Поделиться" onPress={() => void open("share")} />
    : undefined;
  return (
    <Screen
      title={
        section === "overview" ? person?.name || "Страница" : labels[section]
      }
      onBack={back}
      right={compactHeader ? undefined : shareButton}
      refreshing={loading}
      onRefresh={() => void load().then(()=>open(section))}
    >
      <ErrorText error={error} />
      {(sectionLoading || (!person && loading)) ? <ActivityIndicator accessibilityLabel="Загрузка страницы" color={colors.primary} /> : null}
      {!person && !loading && (
        <Button
          secondary
          label="Повторить загрузку"
          onPress={() => void load()}
        />
      )}
      {person && (
        <>
          {section === "overview" && (
            <>
              {compactHeader && shareButton}
              {person.current_user_role === "owner" && step > 0 && (
                <FirstSteps api={api} person={person} step={step} onStep={setStep}
                  onPhoto={() => { setStep(2); void load(); }}
                  onStory={() => {
                    setEditingMemory(null);
                    setCompose(true);
                    setSection("memories");
                  }}
                  onFamily={() => { setStep(0); void open("relatives"); }} />
              )}
              {canEdit ? (
                <SceneGallery key={person.id} person={person} api={api}
                  onSaved={appearance => setPerson(current => current?.id === person.id
                    ? { ...current, appearance_settings: appearance } : current)} />
              ) : <MemorialCover person={person} api={api} />}
              <Text style={s.small}>
                {person.is_public
                  ? "Публичная страница"
                  : "Семейная страница · доступ ограничен"}
              </Text>
              {Boolean(person.description) && (
                <Text selectable style={s.text}>
                  {person.description}
                </Text>
              )}
              {actions.memories && (
                <Row title="Воспоминания"
                  body={canRead ? `${person.memories?.length || 0} сохранённых историй` : "Оставить историю для семьи"}
                  onPress={() => void open("memories")} />
              )}
              {canRead && (
                <>
                  <Row
                    title="Фото и записи"
                    body={`${person.media?.length || 0} материалов`}
                    onPress={() => void open("materials")}
                  />
                </>
              )}
              <Row
                title="Разговор по воспоминаниям"
                body="С источниками и голосовыми ответами"
                onPress={() => void open("chat")}
              />
              <View style={{ height: 4 }} />
              {canRead && (
                <>
                  <Row
                    title="Родные"
                    body="Близкие люди и родственные связи"
                    onPress={() => void open("relatives")}
                  />
                  <Row
                    title="История жизни"
                    body="Воспоминания по датам событий"
                    onPress={() => void open("timeline")}
                  />
                </>
              )}
              {canEdit && (
                <Button
                  secondary
                  label="Управление страницей"
                  onPress={() => void open("manage")}
                />
              )}
            </>
          )}
          {section === "share" && (
            <>
              {actions.publicLink && <View style={s.card}>
                <Text style={s.h2}>Ссылка на страницу</Text>
                <Text style={s.text}>Страницу смогут открыть все, кому передадут ссылку.</Text>
                <Text selectable style={s.small}>{api.publicPageUrl(id)}</Text>
                <Button label="Поделиться ссылкой" busy={saving} onPress={() => void sharePage()} />
              </View>}
              {actions.invite && <View style={s.card}>
                <Text style={s.h2}>Пригласить оставить воспоминание</Text>
                {!actions.publicLink && <Text style={s.text}>Страница останется закрытой. Приглашение не открывает семейный архив.</Text>}
                <Text style={s.text}>По ссылке можно прислать историю без регистрации. Она появится после вашего одобрения.</Text>
                <View style={s.row}>
                  <Text style={[s.text, s.grow]}>Разрешить также 5 вопросов в чате</Text>
                  <Switch value={inviteChat} disabled={saving} onValueChange={value => { setInviteChat(value); setLastInvite(null); }} accessibilityLabel="Чат по приглашению" />
                </View>
                <Button label="Поделиться приглашением" busy={saving} onPress={() => void invite()} />
                {lastInvite && <>
                  <Text selectable style={s.small}>{lastInvite.url}</Text>
                  <Button secondary label="Отключить эту ссылку" disabled={saving} onPress={() => {
                    setSaving(true);
                    void api.revokeInvite(lastInvite.token).then(() => setLastInvite(null))
                      .catch(e => setError(message(e))).finally(() => setSaving(false));
                  }} />
                </>}
              </View>}
              {!actions.share && <Text style={s.text}>Поделиться этой страницей может только владелец.</Text>}
            </>
          )}
          {section === "memories" && actions.memories && (
            <>
              {!compose && actions.addMemory && (
                <Button label="+ Добавить воспоминание"
                  onPress={() => { setEditingMemory(null); setCompose(true); }} />
              )}
              {!compose && person.current_user_role === "owner" ? <>
                <Button secondary label={`На рассмотрении · ${pending.length}`} onPress={() => void open("manage")} />
                <FeaturedAnswers api={api} id={id} owner onLoaded={setSavedAnswers} />
              </> : null}
              {compose && actions.addMemory && (
                canEdit ? (
                  <MemoryComposer
                    leave={leaveStory}
                    key={`${id}-${editingMemory?.id || "new"}`}
                    api={api}
                    id={id}
                    initialMemory={editingMemory || undefined}
                    onSaved={() => {
                      if (step === 2 && !editingMemory) {
                        setStep(3);
                        setSection("overview");
                      }
                      setEditingMemory(null);
                      setCompose(false);
                      void load();
                    }}
                    onCancel={() => {
                      if (step === 2 && !editingMemory) setSection("overview");
                      setCompose(false);
                      setEditingMemory(null);
                    }}
                  />
                ) : (
                  <PublicMemoryComposer
                    api={api}
                    id={id}
                    onSaved={() => {
                      setCompose(false);
                      Alert.alert(
                        "Спасибо за историю",
                        "Воспоминание отправлено владельцу на рассмотрение.",
                      );
                    }}
                    onCancel={() => setCompose(false)}
                  />
                )
              )}
              {canRead && !person.memories?.length && (
                <Empty
                  title="История начинается с малого"
                  body="Любимая фраза, семейная традиция или один памятный день — всё это заслуживает сохранения."
                />
              )}
              {canRead &&
                person.memories?.map((memory) => (
                  <View key={memory.id} style={s.card}>
                      {memory.has_original && <><Text style={s.small}>Исходная запись голоса</Text><AudioPlayer source={api.storySource(id,memory.id)} /></>}
                    {Boolean(memory.title) && <Text style={s.h2}>{memory.title}</Text>}
                    {person.current_user_role === "owner" && savedAnswers.some(row => !row.stale && row.audio_variants.length > 0 && row.source_memory_ids.includes(memory.id)) ? <Button secondary label={`Есть озвученные ответы · ${savedAnswers.filter(row => !row.stale && row.audio_variants.length > 0 && row.source_memory_ids.includes(memory.id)).length}`} onPress={() => setAudioMemoryId(audioMemoryId === memory.id ? null : memory.id)} /> : null}
                    {person.current_user_role === "owner" && audioMemoryId === memory.id ? <FeaturedAnswers api={api} id={id} owner memoryId={memory.id} /> : null}
                    <Text selectable style={s.text}>
                      {memory.content}
                    </Text>
                    {canEdit ? <>
                      <Button secondary label="Редактировать воспоминание" onPress={() => {setEditingMemory(memory);setCompose(true)}} />
                      <Button secondary label="Удалить воспоминание" onPress={() => setDeleteMemoryId(memory.id)} />
                      {deleteMemoryId === memory.id ? <View style={s.card}><Text style={s.text}>Удалить эту историю окончательно? Восстановить её через приложение нельзя.</Text><Button label="Подтвердить удаление" busy={saving} onPress={() => {setSaving(true);void api.deleteMemory(id,memory.id).then(()=>{setDeleteMemoryId(null);return load()}).catch(e=>setError(message(e))).finally(()=>setSaving(false))}} /><Button secondary label="Оставить воспоминание" disabled={saving} onPress={()=>setDeleteMemoryId(null)} /></View> : null}
                    </> : null}
                    <Text style={s.small}>
                      {memory.contributor_name || "Семейное воспоминание"}
                      {memory.event_date
                        ? ` · ${memory.event_date.slice(0, 10)}`
                        : ""}
                    </Text>
                  </View>
                ))}
            </>
          )}
          {section === "materials" && canRead && (
            <>
              <Text style={s.title}>Фото и записи</Text>
              {canEdit && (
                <>
                  <Button
                    label="Добавить фото или видео"
                    busy={uploading}
                    onPress={() => void upload("photos")}
                  />
                  <Button
                    secondary
                    label="Выбрать аудио или файл"
                    disabled={uploading}
                    onPress={() => void upload("file")}
                  />
                </>
              )}
              {!person.media?.length && (
                <Empty
                  title="Семейный альбом"
                  body="Здесь появятся фотографии, видео и записи голоса."
                />
              )}
              {person.media?.map((item) => (
                <MediaItem key={item.id} api={api} item={item} />
              ))}
            </>
          )}
          {section === "chat" && <ChatPanel api={api} id={id} ownerId={person.owner_id} />}
          {section === "relatives" && canRead && (
            <Relatives
              key={`${familyRevision}:${branches.at(-1)?.id ?? id}`}
              api={api}
              rootId={id}
              listing={familyList}
              onChangeView={setFamilyList}
              person={branches.at(-1) ?? person}
              onConverted={next => {
                setBranches([]);
                setFamilyRevision(value => value + 1);
                onOpen(next);
              }}
              onOpen={onOpen}
              onBranch={(next, name) => setBranches(path => {
                if (next === id) return [];
                const previous = path.findIndex(entry => entry.id === next);
                return previous < 0 ? [...path, { id: next, name }] : path.slice(0, previous + 1);
              })}
              onRetry={() => setFamilyRevision(value => value + 1)}
            />
          )}
          {section === "timeline" && canRead && (
            <>
              <Text style={s.title}>История жизни</Text>
              {!sectionLoading && !timeline.length && (
                <Empty
                  title="События жизни"
                  body="Добавьте дату события к воспоминанию — оно появится в хронологии."
                />
              )}
              {timeline.map((event, index) => (
                <View
                  key={`${event.type}-${event.id}-${index}`}
                  style={[
                    s.card,
                    { borderLeftWidth: 3, borderLeftColor: colors.accent },
                  ]}
                >
                  <Text style={s.small}>{event.date_label || event.year}</Text>
                  {Boolean(event.title) && <Text style={s.h2}>{event.title}</Text>}
                  <Text selectable style={s.text}>
                    {event.content}
                  </Text>
                </View>
              ))}
            </>
          )}
          {section === "manage" && canEdit && (
            <>
              <Text style={s.title}>Управление</Text>
              <Field
                label="Имя"
                value={editName}
                onChangeText={(value) => {
                  editDirty.current = true;
                  setEditName(value);
                }}
              />
              <Field
                label="О человеке"
                multiline
                value={editDescription}
                onChangeText={(value) => {
                  editDirty.current = true;
                  setEditDescription(value);
                }}
              />
              <GenderSelect value={editGender} onChange={value => {editDirty.current=true;setEditGender(value)}} />
              {editGender === "female" ? <Field label="Девичья фамилия · необязательно" value={editMaiden} onChangeText={value => {editDirty.current=true;setEditMaiden(value)}} /> : null}
              <Field label="Дата рождения · необязательно" placeholder="ГГГГ-ММ-ДД" value={editBirth} onChangeText={value => {editDirty.current=true;setEditBirth(value)}} />
              <Field label="Дата ухода · если применимо" placeholder="ГГГГ-ММ-ДД" value={editDeath} onChangeText={value => {editDirty.current=true;setEditDeath(value)}} />
              <Text style={s.small}>Для живого человека оставьте дату ухода пустой. Чтобы убрать неверную дату, очистите поле.</Text>
              <Button
                label="Сохранить изменения"
                busy={saving}
                disabled={!editName.trim()}
                onPress={() => void save()}
              />
              {person.current_user_role === "owner" && (
                <>
                  <View style={[s.card, s.row]}>
                    <View style={s.grow}>
                      <Text style={s.text}>Публичная страница</Text>
                      <Text style={s.small}>Просмотр по ссылке и QR</Text>
                    </View>
                    <Switch
                      value={person.is_public}
                      accessibilityLabel="Публичная страница"
                      trackColor={{ true: colors.primary }}
                      onValueChange={(value) => {
                        void api
                          .updateMemorial(id, { is_public: value })
                          .then(() => load())
                          .catch((e) => setError(message(e)));
                      }}
                    />
                  </View>
                  <ChatRelations key={id} api={api} id={id} ownerId={person.owner_id} />
                  <Text style={s.h2}>На рассмотрении · {pending.length}</Text>
                  {pending.map((memory) => (
                    <View key={memory.id} style={s.card}>
                      {memory.has_original && <><Text style={s.small}>Исходная запись голоса</Text><AudioPlayer source={api.storySource(id,memory.id)} /></>}
                      <Text style={s.small}>{memory.contributor_name}</Text>
                      <Text style={s.text}>{memory.content}</Text>
                      <Button
                        label="Опубликовать"
                        disabled={saving}
                        onPress={() => void moderate(memory.id, true)}
                      />
                      <Button
                        secondary
                        label="Отклонить"
                        disabled={saving}
                        onPress={() => void moderate(memory.id, false)}
                      />
                    </View>
                  ))}
                </>
              )}
              <Row
                title="Оформление и настройка голоса"
                body="Открыть полную веб-версию"
                onPress={() =>
                  void Linking.openURL(api.websiteUrl(`/memorials/${id}`))
                }
              />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

export function MemorialScreen(
  props: React.ComponentProps<typeof MemorialContent>,
) {
  return <MemorialContent key={props.id} {...props} />;
}
