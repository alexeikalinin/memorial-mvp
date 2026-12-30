import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo, Animated, AppState, Easing, Image, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions, type ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Icon from "@expo/vector-icons/MaterialCommunityIcons";
import { serif } from "../theme";
import { useSession } from "../auth/session";
import { finishIntro } from "../auth/intro";
import chapters from "../cinema.json";
import { durationFor, guideGesture, lastChapter } from "../utils/albumGuide";

const photos = [
  require("../../assets/cinema/0.webp"), require("../../assets/cinema/1.webp"),
  require("../../assets/cinema/2.webp"), require("../../assets/cinema/3.webp"),
  require("../../assets/cinema/4.webp"), require("../../assets/cinema/5.webp"),
  require("../../assets/cinema/6.webp"), require("../../assets/cinema/7.webp"),
];

const paper = "#fff6e8", gold = "#ffdfa9", dark = "#130f0c";
function gradient(stops: string): ViewStyle {
  const value = "linear-gradient(to bottom, " + stops + ")";
  return Platform.OS === "web" ? { backgroundImage: value } as ViewStyle : { experimental_backgroundImage: value };
}

type Props = { onClose: () => void; onCreate: () => void };

export function FamilyCinema({ onClose, onCreate }: Props) {
  const { api, user } = useSession();
  const closing = useRef(false);
  const finish = (create = false) => {
    if (closing.current) return;
    closing.current = true;
    if (user) finishIntro(api, user);
    onClose();
    if (create) onCreate();
  };
  // Capture the presenting window's safe area before entering the native modal.
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState<boolean | null>(null);
  const [reduced, setReduced] = useState(true);


  useEffect(() => {
    let mounted = true;

    const motion = AccessibilityInfo.addEventListener("reduceMotionChanged", value => {
      setReduced(value);
      if (value) setPaused(true);
    });
    const reader = AccessibilityInfo.addEventListener("screenReaderChanged", value => {
      if (value) setPaused(true);
    });
    void Promise.all([AccessibilityInfo.isReduceMotionEnabled(), Platform.OS === "web" ? false : AccessibilityInfo.isScreenReaderEnabled()])
      .then(([reduce, reading]) => {
        if (!mounted) return;
        setReduced(reduce);
        setPaused(current => current ?? (reduce || reading));
      }).catch(() => { if (mounted) setPaused(true); });
    return () => { mounted = false; motion.remove(); reader.remove(); };
  }, []);

  return (
    <Modal visible presentationStyle="fullScreen" onRequestClose={() => finish()}>
      <View style={[styles.frame, {paddingLeft: insets.left, paddingRight: insets.right,
        paddingTop: insets.top, paddingBottom: insets.bottom}]}>
        <Chapter key={step} index={step} paused={paused !== false} reduced={reduced}
          toggle={() => setPaused(p => !p)} go={setStep} onClose={() => finish()}
          onCreate={() => finish(true)} />
      </View>
    </Modal>
  );
}

function Chapter({ index, paused, reduced, toggle, go, onClose, onCreate }: Props & {
  index: number; paused: boolean; reduced: boolean;
  toggle: () => void; go: (index: number) => void;
}) {
  const {width, height, fontScale} = useWindowDimensions();
  const landscape = width > height;
  const compact = height < 710 || width < 360;
  const pad = compact ? 16 : 24;
  const size = Math.min(compact ? 31 : 43, width * (compact ? 0.089 : 0.097));
  const [, title, accent, text] = chapters[index];
  const last = index === lastChapter;
  const [ready, setReady] = useState(false);
  const [active, setActive] = useState(AppState.currentState !== "background");
  const [held, setHeld] = useState(false);
  const [ended, setEnded] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const [fade] = useState(() => new Animated.Value(0));
  const elapsed = useRef(0);
  const touch = useRef<{x:number; y:number; id:number; time:number} | null>(null);
  const running = active && !paused && !held && !ended && ready;
  const skip = () => last ? go(0) : onCreate();
  const nextLabel = last ? "Создать страницу" : index ? "Далее" : "Начать";

  useEffect(() => {
    const sub = AppState.addEventListener("change", state => {
      setActive(state === "active");
      touch.current = null;
      setHeld(false);
    });
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!ready) return;
    if (reduced) { fade.setValue(1); return; }
    // Opacity and progress share the same image. The progress bar animates width on JS.
    const transition = Animated.timing(fade, {toValue: 1, duration: 450, useNativeDriver: false});
    transition.start();
    return () => transition.stop();
  }, [fade, ready, reduced]);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = Animated.timing(progress, {
      toValue: 1, duration: Math.max(1, durationFor(index) - elapsed.current),
      easing: Easing.linear, useNativeDriver: false,
    });
    timer.start(({finished}) => {
      if (!finished) return;
      if (last) setEnded(true);
      else go(index + 1);
    });
    return () => { elapsed.current += Date.now() - started; timer.stop(); };
  }, [running, progress, index, last, go]);

  return (
    <View style={styles.frame}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, landscape ? {right:"48%"} : {bottom:"26%"}]}>
        <Animated.Image accessible={false} source={photos[index]} resizeMode="cover" onLoadEnd={() => setReady(true)}
          style={[styles.photo, {opacity:fade, transform:[{ scale: reduced ? 1 :
            progress.interpolate({inputRange:[0,1], outputRange:[1,1.065]}) }]}]} />
        <View style={[StyleSheet.absoluteFill, gradient("#130f0ce8, #130f0c22 31%, #130f0c22 56%, #130f0c")]} />
      </View>
      <View style={[styles.header, { paddingHorizontal: pad, paddingTop: compact ? 8 : 15 }]}>
        <View style={styles.meter}>
          {chapters.map(([name], i) => <View key={name} style={styles.track}>
            <Animated.View style={{height: 3, backgroundColor:gold, width: i === index ?
              progress.interpolate({inputRange:[0,1], outputRange:["0%","100%"]}) : i < index ? "100%" : "0%"}} />
          </View>)}
        </View>
        <View style={styles.row}>
          <Image accessibilityLabel="vspomin.ai" resizeMode="contain" source={require("../../assets/logo-dark.png")}
            style={{height:42, width:165, flexShrink:1, marginRight:"auto"}} />
          <Pressable accessibilityRole="button" accessibilityLabel={ended ? "Смотреть сначала" : paused ? "Продолжить" : "Пауза"}
            onPress={ended ? () => go(0) : toggle} style={styles.icon}>
            <Icon accessible={false} color={paper} size={23} name={ended ? "replay" : paused ? "play" : "pause"} />
          </Pressable>
          <Pressable accessibilityRole="button" onPress={skip} style={styles.icon}>
            <Text maxFontSizeMultiplier={1.35} style={styles.skip}>{last ? "Сначала" : "Пропустить"}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Закрыть" onPress={onClose} style={styles.icon}>
            <Icon accessible={false} color={paper} name="close" size={23} />
          </Pressable>
        </View>
      </View>
      <ScrollView style={{flex:1, touchAction:"pan-y"}} contentContainerStyle={styles.story}
        onTouchStart={({nativeEvent:e}) => {
          const t = e.touches[0];
          touch.current = e.touches.length === 1 ? {x:t.pageX, y:t.pageY, id:t.identifier, time:Date.now()} : null;
          setHeld(!!touch.current);
        }}
        onTouchCancel={() => { touch.current = null; setHeld(false); }}
        onTouchEnd={({nativeEvent:e}) => {
          const origin = touch.current, t = e.changedTouches[0];
          touch.current = null;
          setHeld(false);
          if (!origin || !t || origin.id !== t.identifier) return;
          const delta = guideGesture(origin.x, width, t.pageX-origin.x, t.pageY-origin.y, Date.now()-origin.time);
          const next = index + delta;
          if (delta && next >= 0 && next <= lastChapter) go(next);
        }}>
        <View style={[{paddingHorizontal:pad}, landscape && styles.side]}>
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, {top:-110},
            gradient("#130f0c00, #130f0cb8 32%, #130f0cf0 66%, #130f0c")]} />
          <Animated.View style={{transform:[{translateY: reduced ? 0 : fade.interpolate({inputRange:[0,1],outputRange:[9,0]})}]}}>
            <View style={[styles.row, {gap:10, marginBottom: compact ? 8 : 14}]}>
              <View style={{width:26, height:1, backgroundColor:gold}} />
              <Text style={styles.label}>{index ? "Шаг " + index + " из " + lastChapter + (index===5 ? " · Необязательно" : "") : "Вспоминай"}</Text>
            </View>
            <Text accessibilityRole="header" accessibilityLiveRegion="polite"
              style={{fontFamily:serif, color:paper, fontSize:size, lineHeight:size*1.12, letterSpacing:-0.7}}>
              {title}{"\n"}<Text style={{color:gold, fontStyle:"italic"}}>{accent}</Text>
            </Text>
            <Text style={{color:"#f3e9dd", fontSize:compact?15:17, lineHeight:compact?21:25, marginTop:compact?9:15}}>{text}</Text>
          </Animated.View>
        </View>
      </ScrollView>
      <View style={[styles.row, styles.footer, {gap:10, paddingHorizontal:pad, paddingVertical:compact?12:22}, landscape && styles.side]}>
        {index > 0 && <Pressable accessibilityRole="button" accessibilityLabel="Назад" style={styles.back} onPress={() => go(index-1)}>
          <Icon accessible={false} name="arrow-left" size={23} color={paper} />
        </Pressable>}
        <Pressable accessibilityRole="button" accessibilityLabel={nextLabel} onPress={last ? onCreate : () => go(index+1)}
          style={({pressed}) => [styles.next, {opacity:pressed?0.8:1}]}>
          <Text style={styles.primary}>{nextLabel}</Text>
          {fontScale < 1.4 && <Icon accessible={false} name="arrow-right" size={22} color={dark} />}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {flex:1, backgroundColor:dark, overflow:"hidden"},
  photo: {width:"100%", height:"100%"},
  header: {backgroundColor:"#130f0c99", paddingBottom:3, gap:5},
  row: {flexDirection:"row", alignItems:"center"},
  icon: {minHeight:44, minWidth:44, justifyContent:"center", alignItems:"center"},
  skip: {fontSize:14, fontWeight:"500", color:paper},
  meter: {flexDirection:"row", gap:4},
  track: {flex:1, backgroundColor:"#ffffff55", borderRadius:4, overflow:"hidden"},
  story: {flexGrow:1, justifyContent:"flex-end", paddingTop:16},
  side: {width:"54%", alignSelf:"flex-end", backgroundColor:dark},
  label: {flexShrink:1, color:gold, textTransform:"uppercase", fontSize:12, fontWeight:"600", letterSpacing:1.45},
  footer: {backgroundColor:dark},
  back: {width:50, height:50, borderRadius:25, borderColor:"#f2e5d470", borderWidth:1, alignItems:"center", justifyContent:"center"},
  next: {flex:1, minHeight:52, borderRadius:30, backgroundColor:gold, flexDirection:"row", alignItems:"center", justifyContent:"center", gap:9, padding:10},
  primary: {fontSize:16, fontWeight:"600", color:dark, flexShrink:1, textAlign:"center"},
});
