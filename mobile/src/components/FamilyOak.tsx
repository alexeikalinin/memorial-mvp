import React, { useCallback, useEffect, useRef, useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import type { MobileApi } from "../api/client";
import { colors, styles as s } from "../theme";
import { compactName, layoutOak, oakOffset, tileHeight, tileWidth, type Member } from "../utils/FamilyOak";
import { PrivateImage } from "./MediaPlayers";

type Layout = ReturnType<typeof layoutOak>;

function Portrait({ api, person }: { api: MobileApi; person: Member }) {
  const [failed, setFailed] = useState(false);
  const fallback = <View style={styles.photo}><Text style={styles.initials}>{person.initials}</Text></View>;
  return <View style={styles.oval}><View style={styles.unscaled}>{person.photo && !failed ? (
    <PrivateImage
      accessible={false}
      source={api.relativePortraitSource(person.id, person.automaticPhoto, person.portraitVersion)}
      onError={() => setFailed(true)}
      style={[styles.photo, person.deceased && styles.remembrance]}
      fallback={fallback}
    />
  ) : fallback}</View></View>;
}

function Connection({ link }: {link: Layout["bridges"][number]}) {
  const {x1,x2,y1,y2,type} = link;
  const descent = type === "descent";
  const nearby = !descent && y1 === y2 && Math.abs(x1-x2) < 2*tileWidth;
  const start = descent || nearby ? y1 : y1 - tileHeight/2;
  const end = descent || nearby ? y2 : y2 - tileHeight/2;
  const bend = descent ? y2+20 : nearby ? y1 : Math.min(start,end)-14;
  const line = [styles.line, !descent && type === "other" && styles.secondary];
  return <>
    <View style={[line,{left:x1-1,top:Math.min(start,bend),height:Math.abs(start-bend)+1,width:2}]} />
    <View style={[line,{left:Math.min(x1,x2)-1,top:bend-1,width:Math.abs(x1-x2)+2,height:2}]} />
    <View style={[line,{left:x2-1,top:Math.min(end,bend),height:Math.abs(end-bend)+1,width:2}]} />
    {(type === "heart" || type === "heart-broken") &&
      <View style={[styles.heart,{left:(x1+x2)/2-11,top:bend-11}]}>
        <MaterialCommunityIcons name={type} size={18} color={type === "heart" ? colors.primary : "#e4b7a3"} />
      </View>}
  </>;
}

export function FamilyOak({api, tree, listing, onSelect, onExpand, busy}: {
  api: MobileApi;
  tree: Layout;
  listing: boolean;
  onSelect: (person: Member) => void;
  onExpand: (person: Member) => void;
  busy: boolean;
}) {
  const horizontal = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const vertical = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  const window = useWindowDimensions();
  const height = Math.min(tree.height+54, Math.max(300,Math.min(window.height*.59,530)));
  const focus = tree.center;
  const x = oakOffset(tree,width);
  const y = Math.max(0,Math.min(tree.height+54-height,focus.y+27+tileHeight/2-height/2));
  const recenter = useCallback(() => {
    horizontal.current?.scrollTo({x,animated:false});
    vertical.current?.scrollTo({y,animated:false});
  }, [x,y]);
  useEffect(() => {
    if (!listing && width) {
      const frame = requestAnimationFrame(recenter);
      return () => cancelAnimationFrame(frame);
    }
  }, [recenter,width,listing]);

  function tile(person: Member) {
    const selected = person.id === focus.person.id;
    return <View style={[styles.tile, !listing && styles.compact, selected && styles.focus]}>
      <Pressable accessibilityRole="button" accessibilityState={{selected}}
        accessibilityLabel={[person.fullName,person.label,person.years,person.isCard && "Карточка"].filter(Boolean).join(", ")}
        accessibilityHint={selected ? "Открыть страницу или карточку" : "Выбрать в дереве"}
        style={listing ? styles.row : styles.stack} onPress={() => onSelect(person)}>
        <Portrait key={person.id+":"+person.portraitVersion} api={api} person={person} />
        <View style={listing ? s.grow : styles.caption}>
          <Text style={listing ? styles.name : styles.compactName} maxFontSizeMultiplier={listing ? undefined : 1.1}
            numberOfLines={listing ? undefined : 2}>{listing ? person.fullName : compactName(person.fullName)}</Text>
          {!listing && !selected && person.type !== "indirect" && <Text style={styles.role} numberOfLines={1} maxFontSizeMultiplier={1.1}>{person.label}</Text>}
          {listing && <View style={styles.relationship}>
            {person.heart && <MaterialCommunityIcons name={person.heart} color={colors.primary} size={16}/>}
            <Text style={styles.detail}>{person.label}{person.isCard ? " · Карточка" : ""}</Text>
          </View>}
          {!!person.years && <Text style={listing ? styles.detail : styles.years}
            maxFontSizeMultiplier={listing ? undefined : 1.1}>{person.years}</Text>}
        </View>
      </Pressable>
      {person.hasMore && <Pressable accessibilityRole="button" disabled={busy}
        accessibilityLabel={"Показать родных · "+person.fullName} onPress={() => onExpand(person)}
        style={[styles.expand,!listing && styles.corner]}>
        <MaterialCommunityIcons name="plus-circle" size={27} color={colors.primary} />
      </Pressable>}
    </View>;
  }
  if (listing) return <>{tree.rows.map(row => <View key={row.title} style={{gap:8}}>
    <Text accessibilityRole="header" style={styles.name}>{row.title}</Text>
    {row.people.map(p => <View key={p.id}>{tile(p)}</View>)}
  </View>)}</>;

  return <View style={[styles.board,{height}]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    <Image accessible={false} source={require("../../assets/oak.webp")} resizeMode="cover" style={styles.oak} />
    {width > 0 && <ScrollView nestedScrollEnabled ref={vertical} onContentSizeChange={recenter}>
      <ScrollView horizontal nestedScrollEnabled ref={horizontal} onContentSizeChange={recenter}>
        <View style={{width:tree.width+width,height:tree.height+54}}>
          <View style={{left:width/2,top:27,position:"absolute",width:tree.width,height:tree.height}}>
            {tree.bridges.map((link,i) => <Connection key={i} link={link} />)}
            {tree.points.map(p => <View key={p.person.id} style={{position:"absolute",left:p.x-tileWidth/2,top:p.y}}>
              {tile(p.person)}
            </View>)}
          </View>
        </View>
      </ScrollView>
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  board:{marginHorizontal:-14,overflow:"hidden",borderRadius:18,backgroundColor:colors.bg},
  oak:{...StyleSheet.absoluteFill,width:"100%",height:"100%",opacity:.55},
  line:{position:"absolute",backgroundColor:colors.primary},
  secondary:{backgroundColor:colors.muted},
  heart:{position:"absolute",width:22,height:22,borderRadius:11,alignItems:"center",justifyContent:"center",backgroundColor:colors.bg},
  tile:{...s.row,backgroundColor:colors.surface,borderWidth:1,borderColor:colors.border,borderRadius:15,gap:0},
  compact:{width:tileWidth,height:tileHeight},
  focus:{backgroundColor:"#3c3022",borderColor:colors.primary,borderWidth:2},
  row:{...s.row,flex:1,padding:10},
  stack:{flex:1,alignItems:"center",justifyContent:"center",gap:3},
  caption:{alignSelf:"stretch",paddingHorizontal:3},
  compactName:{fontSize:14,lineHeight:16,textAlign:"center",color:colors.text,fontWeight:"600"},
  role:{fontSize:13,lineHeight:15,textAlign:"center",color:colors.primary},
  years:{fontSize:13,lineHeight:16,textAlign:"center",color:colors.muted},
  expand:{minWidth:44,minHeight:44,alignItems:"center",justifyContent:"center"},
  corner:{position:"absolute",top:-5,right:-6},
  oval: { width: 50, height: 50, borderRadius: 25, overflow: "hidden", borderWidth: 1, borderColor: colors.accent, transform: [{scaleX: 0.82}] },
  unscaled: { flex: 1, transform: [{scaleX: 1 / 0.82}] },
  photo: { width: "100%", height: "100%", backgroundColor: colors.warm, alignItems: "center", justifyContent: "center" },
  initials: { fontSize: 17, color: colors.primary, fontWeight: "600" },
  name: { ...s.h2, fontSize: 17, lineHeight: 22 },
  remembrance: { opacity: 0.78 },
  relationship: { flexDirection: "row", alignItems: "center", gap: 4 },
  detail: { flexShrink: 1, fontSize: 15, lineHeight: 21, color: colors.muted },
});
