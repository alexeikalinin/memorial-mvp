import React, { useEffect, useRef, useState } from "react";
import { File, Paths } from "expo-file-system";
import { AppState, Platform, Text, View } from "react-native";
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import {
  ApiError,
  type MobileApi,
  type StoryText,
  type UploadFile,
} from "../api/client";
import { Button, ErrorText, Field, message } from "./UI";
import { AudioPlayer } from "./MediaPlayers";
import { styles as s } from "../theme";
import { dictationError } from "../media/recording";

type Story = StoryText & { audio: string | null; transcribed: boolean };
const blank: Story = {
  title: "",
  content: "",
  event_date: "",
  audio: null,
  transcribed: false,
};
const remote = "server";
async function recording(uri: string): Promise<UploadFile> {
  if (Platform.OS !== "web")
    return { uri, name: "voice.m4a", type: "audio/mp4" };
  const file = await (await fetch(uri)).blob();
  return {
    uri,
    file,
    name: file.type.includes("mp4") ? "voice.mp4" : "voice.webm",
    type: file.type,
  };
}

export function StoryComposer({
  api,
  id,
  onSaved,
  onCancel,
  leave,
}: {
  api: MobileApi;
  id: number;
  onSaved: () => void;
  onCancel: () => void;
  leave?: React.Ref<() => void>;
}) {
  const [story, updateStory] = useState(blank);
  const [audioVersion, setAudioVersion] = useState("");
  const latest = useRef(blank);
  function setStory(value: Story) {
    latest.current = value;
    setNotice(
      value.event_date && !validDate(value.event_date)
        ? "Для сохранения завершите ввод даты или очистите её."
        : "Сохраняем черновик…",
    );
    updateStory(value);
  }
  const [phase, setPhase] = useState<
    "opening" | "failed" | "ready" | "conflict"
  >("opening");
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  // An in-flight draft save must not dismiss a failed transcription.
  const [confirmVoice, setConfirmVoice] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speechError, setSpeechError] = useState("");
  const fileName = useRef("");
  // Browser multipart uploads normalize paragraph breaks to CRLF. Publish the
  // exact text returned for the saved revision so the API can compare it.
  const draftContent = useRef("");
  const version = useRef(""),
    saved = useRef(blank),
    conflict = useRef(false);
  const queue = useRef(Promise.resolve()),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY),
    status = useAudioRecorderState(recorder);
  const [capturing, setCapturing] = useState(false);
  const running = useRef(false);
  const [reload, reopen] = useState(0);
  useEffect(() => {
    let active = true;

    api
      .getDraft(id)
      .then((d) => {
        if (!active) return;
        const item = d
          ? {
              title: d.title,
              content: d.content,
              event_date: d.event_date,
              audio: d.file_name ? remote : null,
              transcribed: d.transcribed,
            }
          : blank;
        saved.current = item;
        fileName.current = d?.file_name || "";
        version.current = d?.revision || "";
        draftContent.current = item.content;
        conflict.current = false;
        setAudioVersion(version.current);
        setStory(item);
        setSpeechError("");
        setError("");
        setPhase("ready");
        setNotice(
          d
            ? "Ваш черновик открыт. Продолжайте с того места, где остановились."
            : "Черновик сохраняется только для вас.",
        );
      })
      .catch(() => {
        if (active) setPhase("failed");
      });
    return () => {
      active = false;
    };
  }, [api, id, reload]);
  useEffect(
    () => () => {
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    },
    [],
  );
  const persist = React.useCallback(
    (next: Story) => {
      clearTimeout(timer.current);
      const task = queue.current.then(async () => {
        if (conflict.current) throw Error("Другая версия");
        if (saved.current === next) return;
        const { title, content, event_date, audio, transcribed } = next;
        const file =
          audio === saved.current.audio
            ? undefined
            : audio && audio !== remote
              ? await recording(audio)
              : null;
        try {
          const d = await api.saveDraft(
            id,
            { title, content, event_date },
            version.current,
            transcribed,
            file,
          );
          version.current = d.revision;
          draftContent.current = d.content;
          saved.current = next;
          setAudioVersion(d.revision);
          if (latest.current !== next) return;
          setNotice(
            "Черновик сохранён. Продолжить можно с другого устройства в том же аккаунте.",
          );
          setError("");
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) {
            conflict.current = true;
            setPhase("conflict");
          }
          throw e;
        }
      });
      queue.current = task.catch(() => {});
      return task;
    },
    [api, id, setNotice, setPhase, setError],
  );
  useEffect(() => {
    if (phase !== "ready" || saved.current === story) return;
    if (story.event_date && !validDate(story.event_date)) return;
    timer.current = setTimeout(() => {
      void persist(story).catch(() =>
        setNotice(
          "Черновик не сохранён. Проверьте соединение и нажмите «Продолжить позже».",
        ),
      );
    }, story.audio !== saved.current.audio ? 0 : 700);
    return () => clearTimeout(timer.current);
  }, [story, phase, persist]);
  const run = async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        conflict.current = true;
        setPhase("conflict");
      } else setError(message(e));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const transcribe = async (audio: string) => {
    if (audio !== remote)
      return api.transcribe(id, await recording(audio));
    await persist(latest.current);
    const source = api.storySource(id, version.current);
    const name = fileName.current;
    if (!/^voice\.(mp4|wav|webm|mp3|ogg)$/.test(name))
      throw Error("Этот формат можно прослушать. Напишите текст вручную.");
    if (Platform.OS === "web") {
      const response = await fetch(source.uri, {
        headers: source.headers,
        cache: "no-store",
      });
      if (!response.ok)
        throw Error("Не удалось открыть запись. Проверьте сохранённую версию.");
      return api.transcribe(id, {
        uri: source.uri,
        file: await response.blob(),
        name,
      });
    }
    const temp = new File(Paths.cache, `draft-${Date.now()}-${name}`);
    try {
      await File.downloadFileAsync(source.uri, temp, {
        headers: source.headers,
      });
      return await api.transcribe(id, {
        uri: temp.uri,
        name,
        type: temp.type || "application/octet-stream",
      });
    } finally {
      if (temp.exists) temp.delete();
    }
  };
  const addTranscript = async () => {
    const { audio, transcribed } = latest.current;
    if (!audio || transcribed) return;
    setSpeechError("");
    setTranscribing(true);
    try {
      const text = (await transcribe(audio)).text?.trim();
      if (latest.current.audio !== audio || conflict.current) return;
      if (!text) {
        setSpeechError("Не удалось разобрать речь. Попробуйте ещё раз или введите текст вручную.");
        return;
      }
      setStory({
        ...latest.current,
        content: [latest.current.content, text].filter(Boolean).join("\n\n"),
        transcribed: true,
      });
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) throw e;
      setSpeechError(e instanceof ApiError ? dictationError(e.status) : message(e));
    } finally {
      setTranscribing(false);
    }
  };
  const toggle = async () => {
    if (capturing) {
      try {
        await recorder.stop();
        if (!recorder.uri) throw Error("Запись не получена. Попробуйте ещё раз.");
        setStory({ ...latest.current, audio: recorder.uri, transcribed: false });
      } finally {
        setCapturing(false);
        await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      }
      // setStory updates the ref synchronously, before React renders the new audio.
      await addTranscript();
      return;
    }
    if (!(await AudioModule.requestRecordingPermissionsAsync()).granted)
      throw Error("Разрешите доступ к микрофону в настройках или напишите историю.");
    try {
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setCapturing(true);
    } catch (e) {
      await setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
      throw e;
    }
  };
  const interrupt = React.useRef(toggle);
  useEffect(() => { interrupt.current = toggle; });
  useEffect(() => {
    if (phase !== "ready") return;
    const subscription = AppState.addEventListener("change", state => {
      if (running.current || conflict.current) return;
      if (state === "background") {
        if (capturing) void run(interrupt.current);
        else if (latest.current !== saved.current &&
            (!latest.current.event_date || validDate(latest.current.event_date)))
          void run(() => persist(latest.current));
      } else if (state === "active" && !capturing && latest.current === saved.current) {
        setPhase("opening");
        reopen(n => n + 1);
      }
    });
    return () => subscription.remove();
  }, [capturing, persist, phase]);
  const finish = async (publish: boolean) => {
    if (story.event_date && !validDate(story.event_date))
      throw Error("Проверьте дату события. Например, 1980-05-17.");
    await persist(story);
    if (!publish) {
      onCancel();
      return;
    }
    await api.createMemory(id, {
      content: draftContent.current,
      title: story.title || undefined,
      event_date: story.event_date
        ? story.event_date + "T00:00:00Z"
        : undefined,
      draft_revision: version.current,
    });
    onSaved();
  };
  const locked = busy || capturing;
  React.useImperativeHandle(leave, () => () => {
    if (phase === "conflict") return;
    if (locked || running.current) {
      setError("Сначала остановите запись или дождитесь завершения операции.");
      return;
    }
    if (phase === "ready" && saved.current !== story) {
      void run(() => finish(false));
      return;
    }
    onCancel();
  });
  if (phase === "opening")
    return <Text style={s.text}>Открываем черновик…</Text>;
  if (phase === "failed")
    return (
      <View style={s.card}>
        <Text style={s.text}>Не удалось проверить сохранённую историю.</Text>
        <Button
          label="Повторить"
          onPress={() => {
            setPhase("opening");
            reopen((n) => n + 1);
          }}
        />
        <Button secondary label="Назад" onPress={onCancel} />
      </View>
    );
  if (phase === "conflict")
    return (
      <View style={s.card}>
        <Text style={s.text}>
          История изменилась на другом устройстве. Скопируйте свой текст, прежде
          чем открыть сохранённую версию. Несохранённая запись будет потеряна.
        </Text>
        <Text selectable style={s.text}>
          {story.title}
          {"\n"}
          {story.content}
        </Text>
        {story.audio && story.audio !== remote && (
          <AudioPlayer source={{ uri: story.audio }} />
        )}
        <Button
          label="Открыть сохранённую версию"
          onPress={() => {
            setPhase("opening");
            reopen((n) => n + 1);
          }}
        />
      </View>
    );
  return (
    <View style={s.card}>
      <Text style={s.h2}>Расскажите историю</Text>
      <Text style={s.small} accessibilityLiveRegion="polite">
        {notice}
      </Text>
      {capturing ? (
        <Button
          label={`Остановить · ${Math.floor(status.durationMillis / 1000)} сек`}
          disabled={busy}
          onPress={() => void run(toggle)}
        />
      ) : !story.audio ? (
        confirmVoice ? (
          <>
            <Text style={s.small} accessibilityLiveRegion="polite">
              После остановки запись автоматически отправится на расшифровку в OpenAI.
              Текст можно будет исправить до сохранения.
            </Text>
            <Button label="Начать запись" disabled={busy} onPress={() => {
              setConfirmVoice(false);
              void run(toggle);
            }}/>
            <Button label="Оставить только текст" secondary disabled={busy}
              onPress={() => setConfirmVoice(false)}/>
          </>
        ) : (
          <Button label="Записать голосом" secondary disabled={busy}
            onPress={() => setConfirmVoice(true)}/>
        )
      ) : (
        <>
          <AudioPlayer
            source={
              story.audio === remote
                ? api.storySource(id, audioVersion)
                : { uri: story.audio }
            }
          />
          <Text style={s.small}>
            После сохранения голос смогут слушать вы и владелец страницы.
          </Text>
          {!story.transcribed && (
            <>
              {transcribing ? (
                <Text style={s.text} accessibilityLiveRegion="polite">Переводим запись в текст…</Text>
              ) : !busy ? (
                <Button
                  label={speechError ? "Повторить расшифровку" : "Перевести в текст"}
                  onPress={() => void run(addTranscript)}
                />
              ) : null}
              <ErrorText error={speechError} />
            </>
          )}
          {!story.content.trim() && story.audio !== remote && (
            <>
              <Text style={s.small}>
                Чтобы оставить запись без текста, можно добавить её в раздел
                «Фото и записи». Доступ будет таким же, как у других материалов
                страницы.
              </Text>
              <Button
                secondary
                disabled={busy}
                label="Добавить аудио в материалы"
                onPress={() =>
                  void run(async () => {
                    await api.uploadMedia(id, await recording(story.audio!));
                    const next = { ...story, audio: null, transcribed: false };
                    setStory(next);
                    await persist(next);
                    onSaved();
                  })
                }
              />
            </>
          )}
          <Button
            secondary
            disabled={busy}
            label="Убрать запись"
            onPress={() => {
              setSpeechError("");
              setStory({ ...story, audio: null, transcribed: false });
            }}
          />
        </>
      )}
      <Field
        label="Ваше воспоминание"
        multiline
        editable={!busy}
        value={story.content}
        onChangeText={(content) => setStory({ ...story, content })}
      />
      <Field
        label="Название · необязательно"
        editable={!busy}
        value={story.title}
        onChangeText={(title) => setStory({ ...story, title })}
      />
      <Field
        label="Дата события · необязательно"
        editable={!busy}
        placeholder="ГГГГ-ММ-ДД"
        value={story.event_date}
        onChangeText={(event_date) => setStory({ ...story, event_date })}
      />
      <ErrorText error={error} />
      <Button
        label="Сохранить"
        busy={busy && !transcribing}
        disabled={locked || !story.content.trim()}
        onPress={() => void run(() => finish(true))}
      />
      <Button
        secondary
        label="Продолжить позже"
        disabled={locked}
        onPress={() => void run(() => finish(false))}
      />
    </View>
  );
}
function validDate(value: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  );
}
