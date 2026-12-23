import React from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import type { Memorial, MobileApi } from "../api/client";
import { colors, serif, styles as s } from "../theme";
import { memorialCover } from "../utils/memorialCover";
import { fullLifeDates } from "../utils/personDates";
import { SceneFlames } from "./SceneFlames";
import { sceneImages } from "./sceneImages";
import { PrivateImage } from "./MediaPlayers";

export function Ornament({ cell, flowers = false, size = flowers ? 86 : 68 }: { cell: number; flowers?: boolean; size?: number }) {
  // White lilies, pink roses and purple asters share the new three-cell strip.
  const freshIndex = flowers ? [19, 9, 28].indexOf(cell) : -1;
  const fresh = freshIndex >= 0;
  const index = fresh ? freshIndex : cell;
  const cols = fresh ? 3 : flowers ? 6 : 5;
  return (
    <View style={{ width: size, height: size, overflow: "hidden" }}>
      <Image
        accessible={false}
        source={fresh ? require("../../assets/fresh.webp") : flowers ? require("../../assets/flowers-6x6-v2.png") : require("../../assets/candles-5x2-v1.png")}
        resizeMode="stretch"
        style={{
          width: cols * size,
          height: (fresh ? 1 : flowers ? 6 : 2) * size,
          left: -(index % cols) * size,
          top: -Math.floor(index / cols) * size,
          position: "absolute",
        }}
      />
    </View>
  );
}

function SceneArtwork({ scene, background }: { scene: string; background: string }) {
  const [loaded, setLoaded] = React.useState(false);
  return (
    <>
      <Image accessible={false} source={sceneImages[scene]} style={styles.artwork}
        resizeMode="cover" fadeDuration={0} onLoad={() => setLoaded(true)} />
      {loaded && <>
        <SceneFlames scene={scene} />
        <View pointerEvents="none" style={[styles.fade, {
          backgroundImage: `linear-gradient(to bottom, ${background}00 0%, ${background}33 30%, ${background}CC 75%, ${background} 100%)`,
        }]} />
      </>}
    </>
  );
}

export function MemorialCover({ person, api }: { person: Memorial; api: MobileApi }) {
  const { scene, theme, familyPhoto, quote, flowers, candle } = memorialCover(person);
  const version = [person.cover_photo_id, person.updated_at].join("-");
  const [unavailable, setUnavailable] = React.useState<string | null>(null);
  const initials = person.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join("");
  const portrait = !scene && theme === "portrait";
  const album = !!scene || theme === "album";
  // Leave the central lantern handles and the higher bouquets unobstructed.
  const highCenter = scene && ["autumn", "eternal", "heritage", "porcelain"].includes(scene.id);
  const dates = fullLifeDates(person);
  const ink = { color: scene?.ink ?? colors.text };

  const photo = person.cover_photo_id && unavailable !== version ? (
        <PrivateImage
          accessibilityLabel={person.name}
          key={version}
          onError={() => setUnavailable(version)}
          source={api.coverPortraitSource(person.id, version)}
          style={scene ? styles.scenePortrait : portrait ? styles.full : album ? styles.arch : styles.round}
        />
      ) : (
        <View style={[styles.initial, scene ? styles.scenePortrait : styles.round]}>
          <Text style={[s.title, {color: "#46301C"}]}>{initials}</Text>
        </View>
      );
  return (
    <View style={[styles.cover, scene ? { backgroundColor: scene.bg } : styles[theme]]}>
      {scene ? (
        <View style={styles.art}>
          <SceneArtwork key={scene.id} scene={scene.id} background={scene.bg} />
          <View style={[styles.frame, highCenter && styles.shortFrame]}>
            {/* The inverse transform keeps the face undistorted inside the oval mask. */}
            <View style={[styles.unscaled, highCenter && styles.shortUnscaled]}>{photo}</View>
          </View>
        </View>
      ) : photo}
      <View style={[styles.caption, scene && styles.sceneCaption, portrait && styles.darkCaption]}>
        <Text style={[styles.name, ink, album && { fontFamily: serif }, scene && styles.sceneName, portrait && styles.left]}>
          {person.name}{person.maiden_name ? ` (${person.maiden_name})` : ""}
        </Text>
        {!!dates && <Text style={[styles.dates, ink, portrait && styles.left]}>{dates}</Text>}
        {!!quote && <Text textBreakStrategy="balanced" style={[styles.quote, ink, portrait && styles.left]}>{quote}</Text>}
        {(flowers !== null || candle !== null) && (
          <View style={styles.ornaments}>
            {flowers !== null && <Ornament flowers cell={flowers} />}
            {candle !== null && <Ornament cell={candle} />}
          </View>
        )}
      </View>
      {!scene && !!familyPhoto && (
        <PrivateImage
          accessibilityLabel="Семейный кадр"
          source={api.mediaSource(familyPhoto)}
          style={styles.familyPhoto}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  artwork: { width: "100%", height: "100%" },
  fade: { position: "absolute", bottom: 0, left: 0, right: 0, height: "6%" },
  art: { width: "100%", aspectRatio: 1, alignItems: "center" },
  frame: { position: "absolute", top: "3%", width: "51%", aspectRatio: 1, borderRadius: 500, transform: [{ scaleX: 0.82 }],
    borderColor: "#E6CB9B", borderWidth: 3, backgroundColor: "#EEE9DE", overflow: "hidden", alignItems: "center", justifyContent: "center" },
  unscaled: { width: "100%", height: "100%", transform: [{ scaleX: 1 / 0.82 }] },
  shortFrame: { width: "42%", top: "2.5%", transform: [{ scaleX: 0.9 }] },
  shortUnscaled: { transform: [{ scaleX: 1 / 0.9 }] },
  scenePortrait: { width: "100%", height: "100%", marginTop: 0 },
  cover: { alignItems: "center", borderRadius: 20, overflow: "hidden" },
  album: { backgroundColor: colors.surface, paddingTop: 24 },
  portrait: { backgroundColor: colors.surface },
  family: { backgroundColor: colors.surface, paddingTop: 24 },
  full: { width: "100%", aspectRatio: 1.05, maxHeight: 420 },
  arch: { width: "62%", aspectRatio: 0.85, maxHeight: 350, borderTopLeftRadius: 300, borderTopRightRadius: 300 },
  round: { width: 108, height: 108, borderRadius: 54 },
  initial: { backgroundColor: "#EEE9DE", justifyContent: "center", alignItems: "center", marginTop: 16 },
  caption: { alignSelf: "stretch", padding: 20, gap: 10 },
  sceneCaption: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 16, gap: 6 },
  sceneName: { fontSize: 28 },
  darkCaption: { backgroundColor: colors.surface },
  name: { fontSize: 32, textAlign: "center" },
  dates: { fontSize: 16, letterSpacing: 0.8, textAlign: "center" },
  quote: { fontFamily: serif, fontStyle: "italic", fontSize: 20, textAlign: "center" },
  left: { textAlign: "left" },
  ornaments: { flexDirection: "row", alignItems: "center", justifyContent: "center" },
  familyPhoto: { width: "100%", aspectRatio: 1.6 },
});
