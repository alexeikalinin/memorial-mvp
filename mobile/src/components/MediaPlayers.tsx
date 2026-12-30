import { readPortrait } from "../api/portraitCache";
import React from "react";
import {
  Image,
  Text,
  View,
  Linking,
  Platform,
  type ImageProps,
} from "react-native";
import {
  useAudioPlayer,
  useAudioPlayerStatus,
  setAudioModeAsync,
} from "expo-audio";
import { useVideoPlayer, VideoView } from "expo-video";
import { Button, ErrorText } from "./UI";
import { styles as s } from "../theme";
import type { MobileApi, Media } from "../api/client";
type Source = { uri: string; headers?: Record<string, string> };

const isPortrait = (uri: string) => /\/media\/portrait\/\d+\/(cover|avatar)\.jpg\?v=/.test(uri);
// HTML media elements cannot set bearer headers. Never embed credentials in URLs.
function ProtectedMedia({
  source,
  children,
  fallback,
}: {
  fallback?: React.ReactNode;
  source: Source;
  children: (value: Source) => React.ReactNode;
}) {
  const token = source.headers?.Authorization;
  const uri = source.uri;
  const [result, setResult] = React.useState<{
    uri: string;
    token: string;
    url?: string;
  }>();
  const [retry, setRetry] = React.useState(0);
  React.useEffect(() => {
    if (!token) return;
    if (isPortrait(uri)) {
      let active = true;
      void readPortrait(uri + "&oval=true", token).then(
        url => { if (active) setResult({ uri, token, url }); },
        () => { if (active) setResult({ uri, token }); },
      );
      return () => { active = false; };
    }
    if (Platform.OS !== "web") return;
    const controller = new AbortController();
    let url: string | undefined;
    void fetch(uri, {
      headers: { Authorization: token },
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => {
        if (!response.ok) throw Error();
        return response.blob();
      })
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setResult({ uri, token, url });
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult({ uri, token });
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [uri, token, retry]);
  if (!token || (Platform.OS !== "web" && !isPortrait(uri))) return <>{children(source)}</>;
  if (result?.uri !== uri || result.token !== token)
    return fallback ?? <Text style={s.small}>Загрузка…</Text>;
  if (!result.url && Platform.OS !== "web") return <>{children(source)}</>;
  if (!result.url && fallback != null) return fallback;
  if (!result.url)
    return (
      <Button
        secondary
        label="Повторить загрузку"
        onPress={() => {
          setResult(undefined);
          setRetry((n) => n + 1);
        }}
      />
    );
  return <>{children({ uri: result.url })}</>;
}
export function PrivateImage({
  source,
  fallback,
  ...props
}: Omit<ImageProps, "source"> & { source: Source; fallback?: React.ReactNode }) {
  return (
    <ProtectedMedia source={source} fallback={fallback}>
      {(value) => <Image {...props} source={value} />}
    </ProtectedMedia>
  );
}
export function AudioPlayer({ source }: { source: Source }) {
  return (
    <ProtectedMedia source={source}>
      {(value) => <AudioControl source={value} />}
    </ProtectedMedia>
  );
}
function AudioControl({
  source,
}: {
  source: { uri: string; headers?: Record<string, string> };
}) {
  const [attempt,retry]=React.useState(0);
  return <Playback key={source.uri+":"+attempt} source={source} retry={()=>retry(n=>n+1)} />;
}
function Playback({source,retry}:{source: Source; retry:()=>void}) {
  const player = useAudioPlayer(source);
  const status = useAudioPlayerStatus(player);
  const timer=React.useRef<ReturnType<typeof setTimeout>|undefined>(undefined);
  const [failed,setFailed]=React.useState(false);
  React.useEffect(()=>{
    if(status.playing||status.error||status.didJustFinish) clearTimeout(timer.current);
    return ()=>clearTimeout(timer.current);
  },[status.playing,status.error,status.didJustFinish]);
  async function toggle() {
    try {
      if(status.playing){player.pause();return;}
      clearTimeout(timer.current);
      await setAudioModeAsync({allowsRecording:false,playsInSilentMode:true});
      if(status.didJustFinish) await player.seekTo(0);
      player.play();
      timer.current=setTimeout(()=>{player.pause();setFailed(true)},15000);
    } catch {setFailed(true);}
  }
  if (failed || status.error || status.playbackState==="failed") return <>
    <ErrorText error="Не удалось воспроизвести запись. Проверьте соединение и доступ к странице."/>
    <Button label="Загрузить запись заново" secondary onPress={retry}/>
  </>;
  return <Button secondary label={status.playing?"Пауза":"▶ Прослушать"} onPress={()=>void toggle()}/>;
}
function VideoPlayer({
  source,
}: {
  source: { uri: string; headers?: Record<string, string> };
}) {
  const player = useVideoPlayer(source);
  return (
    <VideoView
      player={player}
      style={{ height: 220, width: "100%", borderRadius: 12 }}
      nativeControls
    />
  );
}
export function MediaItem({ api, item }: { api: MobileApi; item: Media }) {
  const source = api.mediaSource(item.id);
  return (
    <View style={s.card}>
      {item.media_type === "photo" ? (
        <PrivateImage
          accessibilityLabel={item.file_name}
          source={source}
          resizeMode="contain"
          style={{ width: "100%", height: 240, borderRadius: 12 }}
        />
      ) : item.media_type === "video" ? (
        <ProtectedMedia source={source}>
          {(value) => <VideoPlayer source={value} />}
        </ProtectedMedia>
      ) : item.media_type === "audio" ? (
        <AudioPlayer source={source} />
      ) : (
        <Button
          secondary
          label="Открыть документ"
          onPress={() => void Linking.openURL(source.uri)}
        />
      )}
      <Text style={s.small}>{item.file_name}</Text>
    </View>
  );
}
