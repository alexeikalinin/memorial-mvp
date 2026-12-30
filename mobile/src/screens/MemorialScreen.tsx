import { PersonFields } from "../components/PersonFields";
import { personDraft,personPayload } from "../utils/personForm";
import { VoiceManager } from "../components/VoiceManager";
import { Bell,Favorite } from "../components/Hub";
import { MemorialSigns } from "../components/MemorialSigns";
import { MemorialMenu } from "../components/MemorialMenu";
import { memorialActions } from "../utils/memorialActions";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Text,
  View,
  BackHandler,
  Alert,
  ActivityIndicator,
  useWindowDimensions,
} from "react-native";
import { router } from "expo-router";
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
import { ApiError } from "../api/client";
import { PrivateRequest } from "../components/PrivateRequest";
import { SharePage } from "../components/SharePage";
import { PublicMemoryComposer } from "../components/PublicMemoryComposer";
import { Relatives } from "../components/Relatives";
import { Choices } from "../components/KinSearch";
import { KinVisibility } from "../components/KinSettings";
import { useScreenRefresh } from "../utils/useScreenRefresh";
import { FirstSteps, PortraitPicker } from "../components/FirstSteps";
import { SceneGallery } from "../components/SceneGallery";
import { MemorialCover } from "../components/MemorialCover";
import { AudioPlayer, MediaItem } from "../components/MediaPlayers";
import { FeaturedAnswers } from "../components/FeaturedAnswers";
import { ChatRelations } from "../components/ChatRelations";
import { PageAccess } from "../components/PageAccess";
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
  | "manage" | "access" | "review" | "signs" | "details" | "dialog";
const labels: Record<Section, string> = {
  overview: "Страница близкого",
  share: "Поделиться",
  memories: "Воспоминания",
  materials: "Фото и записи",
  chat: "Диалог",
  relatives: "Семейное дерево",
  timeline: "Хронология",
  manage: "Управление страницей", access:"Доступ и участники",review:"На рассмотрении",signs:"Знаки памяти",
  details:"Сведения и оформление",dialog:"Диалог и голос",
};
function MemorialContent({
  api,
  id,
  onBack,
  onOpen,
  initialTab,focus,
  welcome = false,
  startInMemories = false,
}: {
  initialTab?:string;focus?:number;
  welcome?: boolean;
  startInMemories?: boolean;
  api: MobileApi;
  id: number;
  onBack: () => void;
  onOpen: (id: number) => void;
}) {
  const [denied,setDenied]=useState(false);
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
    [treeGesture, setTreeGesture] = useState(false),
    [familyList, setFamilyList] = useState(false),
    [familyRevision, setFamilyRevision] = useState(0),
    [branches, setBranches] = useState<Pick<Memorial, "id" | "name">[]>([]),
    [timeline, setTimeline] = useState<TimelineItem[]>([]),
    [pending, setPending] = useState<Memory[]>([]),
    [draft,setDraft]=useState(personDraft()),
    [saving, setSaving] = useState(false),
    [savedAnswers, setSavedAnswers] = useState<SavedAnswer[]>([]),
    [audioMemoryId, setAudioMemoryId] = useState<number | null>(null);
  const generation = useRef(0);
  const sectionRequest = useRef(0);
  const editDirty = useRef(false);
  const [confirmDelete,setConfirmDelete]=useState(false);
  const [deletion,setDeletion]=useState("");
  const [editError, setEditError] = useState("");
  const [saved, setSaved] = useState(false);
  const markEdited = () => {
    editDirty.current = true;
    setEditError("");
    setSaved(false);
  };
  const pendingShortcut = useRef(startInMemories?"memories":initialTab);
  const [fromManage,setFromManage]=useState(false);
  const [context,setContext]=useState(false);
  const [accessRevision, setAccessRevision] = useState(0);
  const openSection = useCallback(async (next: Section, owner: boolean) => {
    const request=++sectionRequest.current;
    setSection(next);setError("");setSectionLoading(true);
    try {
      if(next==="relatives") setFamilyRevision(value => value + 1);
      if(next==="timeline"){const data=await api.getTimeline(id);if(request===sectionRequest.current)setTimeline(data)}
      if(next==="review"&&owner){const data=await api.getPendingMemories(id);if(request===sectionRequest.current)setPending(data)}
    }catch(e){if(request===sectionRequest.current)setError(message(e))}
    finally{if(request===sectionRequest.current)setSectionLoading(false)}
  }, [api, id]);
  const previousRole = useRef<Memorial["current_user_role"]>(undefined);
  const load = useCallback(async (silent = false) => {
    const request = ++generation.current;
    if (!silent) setLoading(true);
    try {
      const result = await api.getMemorial(id);
      if (request !== generation.current) return;
      setDenied(false);
      const owner=result.current_user_role==="owner";
      const changed=previousRole.current!==undefined && previousRole.current!==result.current_user_role;
      previousRole.current=result.current_user_role;
      if(changed){
        sectionRequest.current++;
        setSection("overview");setSectionLoading(false);
        setPending([]);setTimeline([]);setSavedAnswers([]);setBranches([]);
        setCompose(false);setFromManage(false);setEditingMemory(null);
        setDeleteMemoryId(null);setConfirmDelete(false);setDeletion("");
        if(!owner&&result.current_user_role!=="editor")editDirty.current=false;
      }
      setPerson(result);
      setContext(owner && !!result.allow_family_context);
      if(!changed && section==="timeline" && result.current_user_role){
        void api.getTimeline(id).then(rows=>{if(request===generation.current)setTimeline(rows)}).catch(e=>{if(request===generation.current)setError(message(e))});
      }
      if(!changed && section==="review" && owner){
        void api.getPendingMemories(id).then(rows=>{if(request===generation.current)setPending(rows)}).catch(e=>{if(request===generation.current)setError(message(e))});
      }
      if(owner && result.allow_family_context===undefined) void api.privacy(id).then(p=>{if(request===generation.current)setContext(!!p.allow_family_context)}).catch(()=>{if(request===generation.current)setContext(false)});
      const tab=pendingShortcut.current;
      pendingShortcut.current=undefined;
      if(tab==="memories"&&result.current_user_role) void openSection("memories",owner);
      if(tab==="signs"&&(owner||result.allow_signs!==false))void openSection("signs",owner);
      if(owner&&(tab==="review"||tab==="voice"||tab==="manage"||tab==="access")) void openSection(tab==="voice"?"dialog":tab,true);
      if (result.current_user_role === "owner" || result.current_user_role === "editor") {
        // The list endpoint includes private recording permissions, unlike the overview.
        void api.listMemories(id).then(memories => {
          if (request === generation.current) setPerson(current => current ? { ...current, memories } : current);
        }).catch(() => { if (request === generation.current) setError("Не удалось обновить записи. Потяните страницу вниз, чтобы повторить."); });
      }
      if (!editDirty.current) {
        setDraft(personDraft(result));
      }
      setError("");
    } catch (e) {
      if(request !== generation.current)return;
      if(e instanceof ApiError && [401,403,404].includes(e.status)){
        sectionRequest.current++;setPending([]);setTimeline([]);setBranches([]);setCompose(false);setEditingMemory(null);setSavedAnswers([]);
        setPerson(null);setDenied(e.status!==404);setSection("overview");
        setError(e.status===404?"Страница недоступна":"");
      }else setError(message(e));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [api, id, openSection, section]);
  useScreenRefresh(load,useCallback(()=>{generation.current++;},[]));
  const leaveStory=useRef<(() => void) | null>(null);
  const back = useCallback(() => {
    setConfirmDelete(false);setDeletion("");
    if(compose && leaveStory.current){leaveStory.current();return}
    if (section === "relatives" && branches.length) setBranches(path => path.slice(0, -1));
    else if (compose) setCompose(false);
    else if(section==="timeline")setSection("memories");
    else if(fromManage&&section!=="manage"){setFromManage(false);setSection("manage")}
    else if (section !== "overview"){setFromManage(false); setSection("overview")}
    else onBack();
  }, [fromManage, compose, section, onBack, branches.length]);
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (section === "overview" && !compose) return false;
      back();
      return true;
    });
    return () => sub.remove();
  }, [back, section, compose]);
  const open = (next: Section) => openSection(next, person?.current_user_role === "owner");
  const manage=(next:Section)=>{setConfirmDelete(false);setDeletion("");setFromManage(true);void open(next)};
  const remove=async()=>{
    if(saving||person?.current_user_role!=="owner"||!confirmDelete||deletion.trim()!==person.name)return;
    setSaving(true);setError("");
    try {
      await api.deleteMemorial(id);
      generation.current++;
      router.dismissTo("/");
    } catch(e){setError(message(e));} finally{setSaving(false);}
  };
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
  const compactHeader = width < 430 || fontScale > 1.15;
  const canRead = !!person?.current_user_role;
  const actions = memorialActions(person);
  const canEdit = actions.edit;
  const save = async () => {
    if (saving) return;
    setEditError("");
    setSaved(false);
    setSaving(true);
    setError("");
    try {
      await api.updateMemorial(id,personPayload(draft));
      editDirty.current = false;
      setSaved(true);
      await load();
    } catch (e) {
      setEditError(message(e));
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
  const menu = person && <>
    <MemorialMenu person={person} onOpen={next => void open(next)} />
    {(canRead || person.is_public) && person.allow_signs!==false && <MemorialSigns key={person.id} api={api} id={person.id} ownerId={person.owner_id} />}
  </>;
  const shareButton = section === "overview" && actions.share
    ? <Button secondary label="Поделиться" onPress={() => void open("share")} />
    : undefined;
  return (
    <Screen
      key={section}
      title={
        section === "overview" ? person?.name || "Страница" : labels[section]
      }
      onBack={back}
      right={section==="overview"?<View style={s.row}>{!compactHeader&&shareButton}<Bell/></View>:<Bell/>}
      scrollEnabled={section !== "relatives" || !treeGesture}
      refreshing={loading}
      onRefresh={() => {void load();if(section==="relatives") setFamilyRevision(v=>v+1);}}
    >
      <ErrorText error={error} />
      {(sectionLoading || (!person && loading)) ? <ActivityIndicator accessibilityLabel="Загрузка страницы" color={colors.primary} /> : null}
      {denied && <PrivateRequest api={api} id={id}/>}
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
              <MemorialCover person={person} api={api} />
              {menu}
              <Favorite id={id}/>
              <Text style={s.small}>
                {person.is_public
                  ? "Страницу можно открыть по ссылке"
                  : "Семейная страница · доступ ограничен"}
              </Text>
              {Boolean(person.description) && (
                <Text selectable style={s.text}>
                  {person.description}
                </Text>
              )}
              {!canEdit && person.allow_access===true && (
                <PrivateRequest api={api} id={id} available={person.allow_access} editor={person.current_user_role==="viewer"}/>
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
          {section === "share" && actions.share && (
            <SharePage api={api} page={person} />
          )}
          {(section==="memories"||section==="timeline") && canRead && !compose && <Choices<"memories"|"timeline">
            label="" value={section} options={[["memories","Список"],["timeline","Хронология"]]} onSelect={v=>void open(v)}/>}
          {section === "memories" && actions.memories && (
            <>
              {!compose && actions.addMemory && (
                <Button label="+ Добавить воспоминание"
                  onPress={() => { setEditingMemory(null); setCompose(true); }} />
              )}
              {!compose && person.current_user_role === "owner" ? <>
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
                  title="Фото и записи"
                  body="Здесь появятся фотографии, видео и записи голоса."
                />
              )}
              {person.media?.map((item) => (
                <MediaItem key={item.id} api={api} item={item} />
              ))}
            </>
          )}
          {section === "chat" && person.allow_chat!==false && <ChatPanel context={context} api={api} id={id} ownerId={person.owner_id} />}
          {section === "relatives" && canRead && (
            <Relatives
              key={`${familyRevision}:${branches.at(-1)?.id ?? id}`}
              api={api}
              rootId={id}
              onGesture={setTreeGesture}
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
          {section==="manage"&&canEdit&&<>
            <View>
              <Row compact title="Сведения и оформление" onPress={()=>manage("details")}/>
              {person.current_user_role==="owner"&&<>
                <Row compact title="Диалог и голос" onPress={()=>manage("dialog")}/>
                <Row compact title="Доступ и участники" onPress={()=>manage("access")}/>
              </>}
            </View>
            {person.current_user_role==="owner"&&(confirmDelete?<View style={s.card}>
              <Text style={[s.text,{color:colors.danger}]}>Удалить мемориал «{person.name}»? Его воспоминания и файлы будут удалены без возможности восстановления. Аккаунт и другие мемориалы останутся.</Text>
              <Field label="Введите имя мемориала для подтверждения" autoCorrect={false} value={deletion} editable={!saving} onChangeText={setDeletion}/>
              <Button secondary label="Отмена" disabled={saving} onPress={()=>{setConfirmDelete(false);setDeletion("")}}/>
              <Button label="Удалить мемориал навсегда" busy={saving} disabled={deletion.trim()!==person.name} onPress={()=>void remove()}/>
            </View>:<Button secondary label="Удалить мемориал" onPress={()=>setConfirmDelete(true)}/>)}
          </>}
          {section==="access"&&person.current_user_role==="owner"&&<>
            <PageAccess key={id} api={api} id={id} ownerId={person.owner_id} name={person.name} onChange={()=>setAccessRevision(v=>v+1)}/>
            <Row compact title="Заявки по этой странице" onPress={()=>router.push(`/notifications?tab=inbox&source=${id}`)}/>
            <KinVisibility api={api} page={person} onSaved={()=>void load(true)}/>
          </>}
          {section==="details"&&canEdit&&<>
            <SceneGallery api={api} person={person} onSaved={appearance=>setPerson(current=>current?{...current,appearance_settings:appearance}:current)}/>
            <PortraitPicker api={api} person={person} onPhoto={()=>void load(true)}/>
            <PersonFields value={draft} onChange={v=>{markEdited();setDraft(v)}} busy={saving}/>
            <ErrorText error={editError}/>
            {saved&&<Text style={[s.text,{color:colors.green}]}>Изменения сохранены</Text>}
            <Button label="Сохранить изменения" busy={saving} onPress={()=>void save()}/>
            <Button secondary label="Отменить изменения" disabled={saving} onPress={()=>{setDraft(personDraft(person));editDirty.current=false;setEditError("");setSaved(false);back()}}/>
          </>}
          {section==="signs"&&<>{person.allow_signs===false&&<Text style={s.text}>Новые знаки отключены в настройках приватности.</Text>}
            <MemorialSigns api={api} id={id} ownerId={person.owner_id} historyOnly={person.allow_signs===false}/></>}
          {person.current_user_role==="owner"&&section==="dialog"&&<>
            <KinVisibility api={api} page={person} dialog onSaved={()=>void load(true)}/>
            <VoiceManager api={api} id={id}/>
            <ChatRelations key={id+"-"+accessRevision} api={api} id={id} ownerId={person.owner_id}/>
          </>}
          {person.current_user_role==="owner"&&section==="review"&&<>
            <Text style={s.h2}>На рассмотрении · {pending.length}</Text>
                  {[...pending].sort((a,b)=>Number(b.id===focus)-Number(a.id===focus)).map((memory) => (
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
          </>}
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
