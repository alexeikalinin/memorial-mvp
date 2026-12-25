import { chatAccess } from "../auth/chatAccess";
import { useSession } from "../auth/session";
import React, { useState } from "react";
import { Switch, Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import { Button, ErrorText, Field, message } from "./UI";
import { ChatAddress } from "./ChatAddress";
import { FeaturedAnswers } from "./FeaturedAnswers";
import { AudioPlayer } from "./MediaPlayers";
import { styles as s, colors } from "../theme";
type Entry = {
  role: "question" | "answer";
  text: string;
  question?: string;
  sources?: string[];
  audio?: string | null;
};
export function ChatPanel({ api, id, ownerId, context }: { context:boolean; api: MobileApi; id: number; ownerId?: number }) {
  const {user} = useSession();
  const { owner, family: eligible, audio: audioAvailable } = chatAccess(user,ownerId);
  const familyAvailable=eligible&&context;
  const [familyChoice, setFamily] = useState<boolean|null>(null);
  const family = familyChoice ?? familyAvailable;
  const [question, setQuestion] = useState(""),
    [entries, setEntries] = useState<Entry[]>([]),
    [busy, setBusy] = useState(false),
    [audio, setAudio] = useState(false),
    [error, setError] = useState("");
  const ask = async () => {
    const text = question.trim();
    if (!text || busy) return;
    setBusy(true);
    setError("");
    setEntries((old) => [...old, { role: "question", text }]);
    setQuestion("");
    try {
      const result = await api.chat(id, text, audioAvailable && audio, familyAvailable && family);
      setEntries((old) => [
        ...old,
        {
          role: "answer",
          text: result.answer,
          question: text,
          sources: result.sources,
          audio: result.audio_url
            ? result.audio_url
            : null,
        },
      ]);
      if (result.audio_error)
        setError("Ответ готов, но озвучивание сейчас недоступно.");
    } catch (e) {
      setError(message(e));
      setQuestion(current => current || text);
      setEntries(old => old.slice(0,-1));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Text style={s.title}>Разговор</Text>
      <Text style={s.subtitle}>
        Ответы создаёт ИИ по воспоминаниям. Сверяйте их с источниками.
      </Text>
      {user && <ChatAddress key={`${id}:${user.id}`} api={api} id={id} />}
      {!owner ? <FeaturedAnswers api={api} id={id} /> : null}
      {audioAvailable ? <View style={[s.card, s.row]}>
        <Text style={[s.text, s.grow]}>Озвучивать ответы</Text>
        <Switch
          value={audio}
          onValueChange={setAudio}
          accessibilityLabel="Озвучивать ответы"
          trackColor={{ true: colors.primary }}
        />
      </View> : null}
      {familyAvailable ? <View style={[s.card,s.row]}><Text style={[s.text,s.grow]}>Искать в семейных воспоминаниях</Text><Switch accessibilityLabel="Искать в семейных воспоминаниях" value={family} onValueChange={setFamily} trackColor={{true:colors.primary}} /></View> : null}
      {entries.map((entry, index) => (
        <View
          key={index}
          style={[
            s.card,
            entry.role === "question" && {
              backgroundColor: colors.warm,
              marginLeft: 24,
            },
          ]}
        >
          <Text style={s.small}>
            {entry.role === "question" ? "Вы" : "Ответ по воспоминаниям"}
          </Text>
          <Text selectable style={s.text}>
            {entry.text}
          </Text>
          {entry.audio ? <AudioPlayer source={api.replySource(entry.audio)} /> : null}
          {!!entry.sources?.length && (
            <View style={{ gap: 8 }}>
              <Text style={[s.small, { fontWeight: "600" }]}>Источники</Text>
              {entry.sources.map((source, i) => (
                <Text selectable key={i} style={s.small}>
                  {source}
                </Text>
              ))}
            </View>
          )}
        </View>
      ))}
      {!entries.length && !question && <>
        <Text style={s.small}>Выберите вопрос или напишите свой. Перед отправкой его можно изменить.</Text>
        {["Как тебя зовут?", "Что ты любишь вспоминать о семье?"].map(q =>
          <Button key={q} secondary label={q} onPress={()=>setQuestion(q)} />)}
      </>}
      <Field
        label="Ваш вопрос"
        multiline
        value={question}
        onChangeText={setQuestion}
      />
      <ErrorText error={error} />
      <Button
        label="Отправить"
        disabled={!question.trim()}
        busy={busy}
        onPress={() => void ask()}
      />
      <Text style={s.small}>
        История этого разговора хранится только до выхода с экрана.
      </Text>
    </>
  );
}
