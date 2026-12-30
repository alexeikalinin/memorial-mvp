import React, { useState } from "react";
import { Text, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import type { Memorial, MobileApi } from "../api/client";
import { styles as s } from "../theme";
import { Button, ErrorText, message } from "./UI";

export function PortraitPicker({api,person,onPhoto,onBusy}:{
  api:MobileApi;person:Memorial;onPhoto:()=>void;onBusy?:(value:boolean)=>void
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uploaded, setUploaded] = useState<number>();
  const portrait = async () => {
    if (busy) return;
    setBusy(true);onBusy?.(true);
    setError("");
    try {
      // If the second request failed, reuse the private upload instead of duplicating it.
      let mediaId = uploaded;
      if (!mediaId) {
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
        if (picked.canceled) return;
        const asset = picked.assets[0];
        const photo = await api.uploadMedia(person.id, {
          uri: asset.uri, file: asset.file, mimeType: asset.mimeType,
          name: asset.fileName || `portrait-${Date.now()}.jpg`,
        });
        mediaId = photo.id;
        setUploaded(mediaId);
      }
      await api.setCover(person.id, mediaId);
      setUploaded(undefined);
      onPhoto();
    } catch (reason) {
      setError(message(reason));
    } finally {
      setBusy(false);onBusy?.(false);
    }
  };

  return <>
        <Text style={s.h2}>Выберите портрет</Text>
        <Text style={s.text}>Подойдёт любимая фотография, где хорошо видно лицо.</Text>
        {person.is_public && <Text style={s.text}>Фотографию увидят все, у кого есть ссылка на страницу.</Text>}
        <ErrorText error={error} />
        <Button label={uploaded ? "Повторить установку портрета" : "Выбрать фотографию"}
          busy={busy} onPress={() => void portrait()} />
  </>;
}

export function FirstSteps({ api, person, step, onStep, onPhoto, onStory, onFamily }: {
  api: MobileApi;
  person: Memorial;
  step: number;
  onStep: (step: number) => void;
  onPhoto: () => void;
  onStory: () => void;
  onFamily: () => void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <View style={s.card}>
      <Text style={s.text} accessibilityLiveRegion="polite">Страница создана · Шаг {step} из 3</Text>
      {step === 1 && <PortraitPicker api={api} person={person} onPhoto={onPhoto} onBusy={setBusy}/>}
      {step === 2 && <>
        <Text style={s.h2}>Сохраните первое воспоминание</Text>
        <Text style={s.text}>Какая фраза сразу напоминает об этом человеке? Можно написать несколько слов или записать голос.</Text>
        <Button label="Добавить воспоминание" onPress={onStory} />
      </>}
      {step === 3 && <>
        <Text style={s.h2}>Добавьте родных</Text>
        <Text style={s.text}>Начните с одного близкого. Личные карточки в семейном дереве бесплатны.</Text>
        <Button label="Перейти к родным" onPress={onFamily} />
      </>}
      {step < 3 && <Button secondary disabled={busy} label="Пропустить шаг" onPress={() => onStep(step + 1)} />}
      <Button secondary disabled={busy} label={step < 3 ? "Пропустить настройку" : "Завершить настройку"}
        onPress={() => onStep(0)} />
    </View>
  );
}
