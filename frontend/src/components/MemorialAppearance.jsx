import MemorialCover, { ThemePicker } from './MemorialCover'
import { createPortal } from 'react-dom'
import { decorationSets, applyDecoration, appearancePayload } from '../utils/decorationSets'
import { useEffect, useRef, useState } from 'react'
import './MemorialAppearance.css'
import spriteCenters from './appearanceSpriteCenters.json'
export const APPEARANCE_FONTS=[['serif','Архивный'],['sans','Простой'],['script','Рукописный'],['georgia','Georgia'],['playfair','Playfair Display'],['lora','Lora'],['cormorant','Cormorant Garamond'],['merriweather','Merriweather'],['pt_serif','PT Serif'],['roboto','Roboto']]
export const FLOWER_TYPES=[['carnations','Гвоздики'],['roses','Розы'],['chrysanthemums','Хризантемы'],['lilies','Лилии'],['asters','Астры'],['gerberas','Герберы']]
export const FLOWER_COLORS=[['red','Красные'],['white','Белые'],['yellow','Жёлтые'],['pink','Розовые'],['purple','Фиолетовые'],['blue','Синие']]
export const CANDLE_TYPES=[['classic','Классическая свеча'],['taper','Тонкая свеча'],['votive','Свеча в стакане'],['lantern','Фонарь'],['lampada','Лампадка'],['pillar','Свеча-столбик'],['beeswax','Восковая свеча'],['tea_light','Чайная свеча'],['memorial_glass','Мемориальная свеча'],['oil_lamp','Масляная лампа']]
export function appearanceDefaults(lang='ru'){return {scene:null,theme:'album',family_photo_id:null,quote:lang==='ru'?'Тепло, которое\nостаётся с нами':'Warmth that\nstays with us',flowers:'red_carnations',flower_type:'lilies',flower_color:'white',candle:'classic',font:'serif',font_size:28,font_name:'serif',font_size_name:48,font_dates:'sans',font_size_dates:16}}
export function normalizeAppearance(value,lang='ru'){const v={...appearanceDefaults(lang),...(value||{})};if(value && !value.flower_type)v.flower_type='carnations';if(value && !value.flower_color)v.flower_color=value?.flowers==='white_carnations'?'white':'red';return Object.fromEntries(Object.entries(v).filter(([k])=>['scene','theme','family_photo_id','quote','flowers','flower_type','flower_color','candle','font','font_size','font_name','font_size_name','font_dates','font_size_dates','layout','layout_mobile'].includes(k)))}
const desktopLayout={quote:{x:.64,y:.30,scale:1},flowers:{x:.82,y:.59,scale:1},candle:{x:.205,y:.82,scale:1},name:{x:.355,y:.48,scale:1},dates:{x:.355,y:.85,scale:1}}
const mobileLayout={quote:{x:.3,y:.65,scale:1},flowers:{x:.76,y:.67,scale:1},candle:{x:.285,y:.3,scale:1},name:{x:.68,y:.23,scale:1},dates:{x:.68,y:.425,scale:1}}
const kinds=['name','dates','quote','flowers','candle']
function useStageSize(ref,enabled=true){
 const [size,setSize]=useState({width:1000,height:300})
 useEffect(()=>{const el=ref.current;if(!el||!enabled)return;const update=()=>{const r=el.getBoundingClientRect();const portrait=el.closest('.hero,.memorial-hero,.public-hero')?.querySelector('.avatar,.memorial-hero-img,.memorial-hero-empty,.public-portrait-wrap');const p=portrait?.getBoundingClientRect();setSize({width:r.width,height:r.height,portrait:p?{left:p.left-r.left,right:p.right-r.left,top:p.top-r.top,bottom:p.bottom-r.top,width:p.width}:null})};let active=true;update();document.fonts?.ready.then(()=>{if(active)update()});const observer=new ResizeObserver(update);observer.observe(el);return()=>{active=false;observer.disconnect()}},[ref,enabled])
 return size
}
function useIdentityHeight(ref,height){
 useEffect(()=>{const hero=ref.current?.closest('.hero,.memorial-hero,.public-hero');if(!hero||!height)return;hero.style.height=`${Math.ceil(height)}px`;return()=>{hero.style.height=''}},[ref,height])
}
function readableLayout(value,size,mobile,settings={},name=''){
 const result=Object.fromEntries(kinds.map(k=>[k,fittedLayout(value,k,size,mobile)]))
 const p=size.portrait
 if(!p)return result
 // The portrait and identity always have reserved space; decoration yields to them.
 const left=p.right+(mobile?18:28),width=Math.max(80,Math.min(mobile?220:360,size.width-left-20))
 const families={serif:'"Instrument Serif", Georgia',sans:'Inter, Arial',script:'Caveat',georgia:'Georgia',playfair:'"Playfair Display"',lora:'Lora',cormorant:'"Cormorant Garamond"',merriweather:'Merriweather',pt_serif:'"PT Serif"',roboto:'Roboto'}
 const context=typeof document!=='undefined'?document.createElement('canvas').getContext('2d'):null
 let font=(settings.font_size_name||48)*(mobile?.625:1)
 const words=name.split(/\s+/).filter(Boolean)
 const measure=text=>{if(!context)return text.length*font*.6;context.font=`${font}px ${families[settings.font_name]||families.serif}`;return context.measureText(text).width}
 const longest=Math.max(1,...words.map(measure))
 font=Math.min(font,font*(width-4)/longest)
 let lines=1,line=''
 for(const word of words){const next=line?`${line} ${word}`:word;if(line&&measure(next)>width){lines++;line=word}else line=next}
 const height=lines*font*1.07
 const top=Math.max(22,p.top+12)
 const nameX=value?.name?Math.max(left+width/2,Math.min(size.width-20-width/2,result.name.x*size.width)):left+width/2
 const nameY=value?.name?Math.max(top+height/2,Math.min(Math.max(top+height/2,size.height-180-height/2),result.name.y*size.height)):top+height/2
 result.name={x:nameX/size.width,y:nameY/size.height,scale:1,width,font}
 result.dates={x:(p.left+p.width/2)/size.width,y:(p.bottom+34)/size.height,scale:1,width:p.width}
 const identityBoxes=[{left:p.left,top:p.top,right:p.right,bottom:p.bottom+60},{left:nameX-width/2-12,top:nameY-height/2-12,right:nameX+width/2+12,bottom:nameY+height/2+12}]
 const rectangle=(item,w,h)=>({left:item.x*size.width-w*item.scale/2,top:item.y*size.height-h*item.scale/2,right:item.x*size.width+w*item.scale/2,bottom:item.y*size.height+h*item.scale/2})
 const overlaps=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top
 const savedQuote=result.quote,savedFlowers=result.flowers
 const quoteWidth=Math.min(mobile?148:245,(size.width-56)/2)
 result.quote={x:(20+quoteWidth/2)/size.width,y:(size.height-65)/size.height,scale:1,width:quoteWidth}
 const flowerWidth=Math.min(mobile?142:180,(size.width-56)/2)
 result.flowers={x:(size.width-20-flowerWidth/2)/size.width,y:(size.height-85)/size.height,scale:flowerWidth/(mobile?142:230)}
 const quoteBox=rectangle(savedQuote,mobile?148:245,115)
 if(value?.quote&&!identityBoxes.some(box=>overlaps(quoteBox,box)))result.quote={...savedQuote,width:mobile?148:245}
 const flowerBox=rectangle(savedFlowers,mobile?142:230,mobile?142:230)
 if(value?.flowers&&![...identityBoxes,rectangle(result.quote,result.quote.width,115)].some(box=>overlaps(flowerBox,box)))result.flowers=savedFlowers
 const candleSize=mobile?58:88
 const protectedBoxes=[...identityBoxes,rectangle(result.quote,result.quote.width,115),rectangle(result.flowers,mobile?142:230,mobile?142:230)]
 const candleIsClear=item=>!protectedBoxes.some(box=>overlaps(rectangle(item,candleSize,candleSize),box))
 if(!candleIsClear(result.candle)){
  // Old saved positions may collide with the readable quote after responsive fitting.
  // Try the free centre first, then scan remaining space without covering text.
  const candidates=[{x:.5,y:(size.height-65)/size.height,scale:1}]
  for(let y=size.height-candleSize/2-12;y>=candleSize/2+12;y-=candleSize+12){
   for(let x=candleSize/2+12;x<=size.width-candleSize/2-12;x+=candleSize+12)candidates.push({x:x/size.width,y:y/size.height,scale:1})
  }
  const clear=candidates.find(candleIsClear)
  if(clear)result.candle=clear
 }
 result.name.requiredHeight=Math.max(mobile?440:390,nameY+height/2+180,p.bottom+(mobile?110:180))
 return result
}
function fittedLayout(value,kind,size,mobile){
 const defaults=mobile?mobileLayout:desktopLayout
 const source={...defaults[kind],...value?.[kind]}
 const dimensions=mobile?{name:[164,126],dates:[164,25],quote:[148,115],flowers:[142,142],candle:[58,58]}:{name:[285,166],dates:[285,28],quote:[245,115],flowers:[230,230],candle:[88,88]}
 const [w,h]=dimensions[kind],gutter=12
 const scale=Math.max(.5,Math.min(source.scale,(size.width-gutter*2)/w,(size.height-gutter*2)/h))
 const hx=(w*scale/2+gutter)/Math.max(1,size.width),hy=(h*scale/2+gutter)/Math.max(1,size.height)
 const result={...source,scale,x:Math.max(hx,Math.min(1-hx,source.x)),y:Math.max(hy,Math.min(1-hy,source.y))}
 // Default mobile candle rests beside the portrait's lower edge. Saved positions stay intact.
 if(kind==='candle'&&mobile&&size.portrait&&!value?.candle){
  const p=size.portrait
  result.x=Math.max(hx,Math.min(1-hx,(p.right-p.width*.2+w*scale/2)/size.width))
  result.y=Math.max(hy,Math.min(1-hy,(p.bottom-h*scale*.2)/size.height))
 }
 if(kind==='candle'&&size.portrait){
  const p=size.portrait,left=result.x*size.width-w*scale/2,right=left+w*scale,top=result.y*size.height-h*scale/2
  if(left<p.right&&right>p.left&&top<p.bottom&&top+h*scale>p.top){
   result.x=Math.min(1-hx,Math.max(result.x,(p.right-p.width*.25+w*scale/2)/size.width))
  }
 }
 return result
}

export function flowerLabel(type,color,lang='ru'){return lang==='ru'?`${FLOWER_COLORS.find(e=>e[0]===color)?.[1]||color} ${FLOWER_TYPES.find(e=>e[0]===type)?.[1]?.toLowerCase()||type}`:`${color} ${type}`}
export function candleLabel(variant,lang='ru'){return lang==='ru'?(CANDLE_TYPES.find(e=>e[0]===variant)?.[1]||variant):variant.replaceAll('_',' ')}
export function FlowerArtwork({type='carnations',color='red'}){
 const fresh = ['white_lilies', 'pink_roses', 'purple_asters'].indexOf(color+'_'+type)
 if (fresh >= 0) return <span className="appearance-real-flowers appearance-flower-sprite fresh-flowers"
   role="img" aria-label={flowerLabel(type,color)} style={{backgroundPosition: `${fresh * 50}% center`}} />
 const row=Math.max(0,FLOWER_TYPES.findIndex(e=>e[0]===type)),col=Math.max(0,FLOWER_COLORS.findIndex(e=>e[0]===color));return <span className="appearance-real-flowers appearance-flower-sprite" role="img" aria-label={flowerLabel(type,color)} style={{backgroundPosition:`${col*20}% ${row*20}%`,transform:`translate(${spriteCenters.flowers[row*6+col][0]}%,${spriteCenters.flowers[row*6+col][1]}%) scale(.82)`}}/>}
export function MemorialCandle({variant='classic'}){if(variant==='none')return null;const index=Math.max(0,CANDLE_TYPES.findIndex(e=>e[0]===variant)),flameY={classic:34,taper:4,votive:45,lantern:60,lampada:55,pillar:8,beeswax:7,tea_light:42,memorial_glass:49,oil_lamp:14}[variant]||34;return <span className={`appearance-candle appearance-candle-sprite appearance-candle-${variant}`} style={{backgroundPosition:`${(index%5)*25}% ${index>=5?100:0}%`,transform:`translate(${spriteCenters.candles[index][0]}%,${spriteCenters.candles[index][1]}%) scale(.85)`}} aria-hidden="true"><span className="appearance-sprite-flame" style={{top:`${flameY}%`}}>
   <span className="wick-light" />
 </span></span>}
function fontInfo(v,kind){return {font:v[kind==='name'?'font_name':kind==='dates'?'font_dates':'font']||'serif',size:v[kind==='name'?'font_size_name':kind==='dates'?'font_size_dates':'font_size']||(kind==='name'?48:kind==='dates'?16:28)}}
function actionBy(name,kind,lang){if(lang!=='ru')return name?`${kind==='flowers'?'Left by':'Lit by'} ${name}`:'Anonymous visitor';if(!name||/Аноним|Anonymous/i.test(name))return kind==='flowers'?'Оставлено анонимно':'Зажжено анонимно';return `${/[ая]$/i.test(name)?(kind==='flowers'?'Оставила':'Зажгла'):(kind==='flowers'?'Оставил':'Зажёг')} ${name}`}
export function signDescription(sign,lang='ru'){const label=sign.kind==='flowers'?flowerLabel(sign.flower_type||'carnations',sign.flower_color||(sign.variant==='white_carnations'?'white':'red'),lang):candleLabel(sign.variant,lang);return `${label}. ${actionBy(sign.display_name,sign.kind,lang)}`}
export function MemorialComposition({settings,lang,candleLit=true,contributors=[],name='',dates=''}){const v=normalizeAppearance(settings,lang),stage=useRef(null),size=useStageSize(stage),mobile=size.width<600,desktop=readableLayout(v.layout,size,false,v,name),compact=readableLayout(v.layout_mobile,size,true,v,name);useIdentityHeight(stage,(mobile?compact:desktop).name.requiredHeight);return <div ref={stage} className={`appearance-stage${mobile?' appearance-mobile':''}`}>{kinds.map(kind=>{const d=desktop[kind],m=compact[kind],f=fontInfo(v,kind);let title=kind==='flowers'?`${flowerLabel(v.flower_type,v.flower_color,lang)} · ${lang==='ru'?'Оформление семьи':'Family decoration'}`:contributors.length?contributors.map(e=>signDescription(e,lang)).join('\n'):`${candleLabel(v.candle,lang)} · ${lang==='ru'?'Оформление семьи':'Family decoration'}`;return <div key={kind} className={`appearance-item appearance-item-${kind}${kind==='candle'&&!candleLit?' appearance-item-unlit':''}`} style={{'--identity-width':`${(mobile?m:d).width||285}px`,'--quote-width':`${(mobile?m:d).width||245}px`,'--identity-font':`${(mobile?m:d).font||48}px`,'--item-x':`${d.x*100}%`,'--item-y':`${d.y*100}%`,'--item-scale':d.scale,'--mobile-x':`${m.x*100}%`,'--mobile-y':`${m.y*100}%`,'--mobile-scale':m.scale}}>{kind==='name'?<h1 className={`appearance-display-name appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{name}</h1>:kind==='dates'?<p className={`appearance-display-dates appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{dates}</p>:kind==='quote'?<p className={`appearance-editable-quote appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{v.quote}</p>:kind==='flowers'?v.flowers!=='none'&&<button type="button" className="appearance-art-button" title={title} aria-label={title}><FlowerArtwork type={v.flower_type} color={v.flower_color}/><span className="appearance-tooltip">{title}</span></button>:v.candle!=='none'&&<button type="button" className="appearance-art-button" title={title} aria-label={title}><MemorialCandle variant={contributors.at(0)?.variant||v.candle}/><span className="appearance-tooltip">{title}{contributors.map(e=><span key={e.id}><br/>{e.comment}<br/>{new Date(e.created_at).toLocaleString(lang==='ru'?'ru-RU':'en-US')}</span>)}</span></button>}</div>})}</div>}
export function ThemedMemorial({ memorial, name, dates, settings, lang, signs, editPhoto, preview = false }) {
 const v = normalizeAppearance(settings, lang)
 const candles = signs?.items?.filter(item => item.kind === 'candle') || []
 const candle = candles.at(0)?.variant || v.candle
 const candleInfo = candles.length
   ? candles.length > 3 ? (lang === 'ru' ? `Свечей за сутки · ${candles.length}` : `Candles today · ${candles.length}`) : candles.map(item => [signDescription(item, lang), item.comment, new Date(item.created_at).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-US')].filter(Boolean).join(' · ')).join('\n')
   : candleLabel(candle, lang)
 const flowers = flowerLabel(v.flower_type, v.flower_color, lang)
 return <MemorialCover {...{memorial, name, dates, settings:v, editPhoto, lang}}>
   {v.flowers !== 'none' && <button type="button" className="appearance-art-button" aria-label={flowers}>
     <FlowerArtwork type={v.flower_type} color={v.flower_color}/>
     <span className="appearance-tooltip">{flowers}</span>
   </button>}
   {v.candle !== 'none' && <button type="button" aria-label={candleInfo}
     className={`appearance-art-button${preview || signs?.candle_lit ? '' : ' appearance-item-unlit'}`}>
     <MemorialCandle variant={candle}/>
     <span className="appearance-tooltip">{candleInfo}</span>
   </button>}
 </MemorialCover>
}

function Ornaments({draft, preview, ru, busy}) {
  const update = patch => preview(value => ({...value, ...patch}))
  return <div className="ornament-picker">
    {['flowers', 'candle'].map(kind => {
      const bouquet = kind === 'flowers'
      const choices = bouquet ? FLOWER_TYPES : CANDLE_TYPES
      const current = bouquet ? (draft.flowers === 'none' ? 'none' : draft.flower_type) : draft.candle
      const label = bouquet ? (ru ? 'Цветы' : 'Flowers') : (ru ? 'Свеча' : 'Candle')
      return <section key={kind}>
        <div className="ornament-heading">
          <h3>{label}</h3>
          {bouquet && current !== 'none' && <div role="group" aria-label={ru?'Оттенок цветов':'Flower colour'}>
            {FLOWER_COLORS.map(([id, title], index) => <button key={id} type="button" disabled={busy}
              aria-pressed={draft.flower_color === id} aria-label={ru ? title : id} title={ru ? title : id}
              style={{backgroundColor:['#a32e39','#fffdf2','#efc24c','#edb6c1','#9975ba','#8da9cd'][index]}}
              onClick={() => update({flower_color:id})}/>)}
          </div>}
        </div>
        <div className="ornament-options" role="group" aria-label={label}>
          {[...choices, ['none', bouquet ? 'Без цветов' : 'Без свечи']].map(([id,title]) =>
            <button type="button" key={id} disabled={busy} aria-pressed={current === id}
              onClick={() => update(bouquet ? id === 'none' ? {flowers:'none'} : {flowers:'red_carnations',flower_type:id} : {candle:id})}>
              <span aria-hidden="true">{id === 'none' ? '—' : bouquet ? <FlowerArtwork type={id} color={draft.flower_color}/> : <MemorialCandle variant={id}/>}</span>
              {ru ? title : id.replaceAll('_',' ')}
            </button>)}
        </div>
      </section>
    })}
  </div>
}

export function MemorialAppearanceEditor({memorial,settings,lang,onClose,onSave,controls,previous,name='',dates=''}){
 const[draft,setDraft]=useState(()=>normalizeAppearance(settings,lang)),[busy,setBusy]=useState(false),[error,setError]=useState(''),[selected,select]=useState(null),[guides,setGuides]=useState([])
 const stage=useRef(null),drag=useRef(null),ru=lang==='ru',size=useStageSize(stage,!memorial),mobile=size.width<600,key=mobile?'layout_mobile':'layout'
 const layout=memorial ? null : readableLayout(draft[key],size,mobile,draft,name)
 useIdentityHeight(stage,layout?.name.requiredHeight)
 function position(kind,change,snap=false){if(kind==='dates')return;const box=stage.current.getBoundingClientRect(),el=stage.current.querySelector(`[data-kind="${kind}"]`),rect=el.getBoundingClientRect(),baseW=rect.width/layout[kind].scale,baseH=rect.height/layout[kind].scale,next={...layout[kind],...change};next.scale=Math.max(.5,Math.min(10,next.scale,box.width/baseW,box.height/baseH));const px=Math.min(.5,(baseW*next.scale/2+12)/box.width),py=Math.min(.5,(baseH*next.scale/2+12)/box.height),lines=[];if(snap){for(const axis of ['x','y']){const limit=axis==='x'?box.width:box.height,half=axis==='x'?px:py,candidates=[0,.5,1];for(const other of kinds.filter(k=>k!==kind)){const r=stage.current.querySelector(`[data-kind="${other}"]`).getBoundingClientRect(),a=axis==='x'?(r.left-box.left)/limit:(r.top-box.top)/limit,size=axis==='x'?r.width/limit:r.height/limit;candidates.push(a,a+size/2,a+size)}let best=null,dist=8/limit;for(const target of candidates)for(const ownOffset of [-half,0,half]){const difference=Math.abs(next[axis]+ownOffset-target);if(difference<dist){dist=difference;best={position:target-ownOffset,line:target}}}if(best){next[axis]=best.position;lines.push({axis,value:best.line})}}}next.x=Math.max(px,Math.min(1-px,next.x));next.y=Math.max(py,Math.min(1-py,next.y));Object.assign(next,fittedLayout({[kind]:next},kind,size,mobile));setGuides(lines);setDraft(v=>({...v,[key]:{...layout,[kind]:next}}))}
 function begin(e,kind,resize=false){if(busy||kind!==selected)return;if(!resize&&e.target.closest('button,input,textarea,select'))return;e.preventDefault();select(kind);drag.current={kind,resize,x:e.clientX,y:e.clientY,box:stage.current.getBoundingClientRect(),initial:layout[kind]};e.currentTarget.setPointerCapture(e.pointerId)}
 function move(e){const d=drag.current;if(!d)return;if(d.resize)position(d.kind,{scale:Math.max(.5,Math.min(10,d.initial.scale+(e.clientX-d.x)/140))});else position(d.kind,{x:d.initial.x+(e.clientX-d.x)/d.box.width,y:d.initial.y+(e.clientY-d.y)/d.box.height},true)}
 function cycle(kind,direction){const options=kind==='flowers'?FLOWER_TYPES.map(e=>e[0]):[...CANDLE_TYPES.map(e=>e[0]),'none'],field=kind==='flowers'?'flower_type':'candle',current=options.indexOf(draft[field]);setDraft(v=>({...v,[field]:options[(current+direction+options.length)%options.length],...(kind==='flowers'?{flowers:'red_carnations'}:{})}))}
 async function save(){setBusy(true);setError('');try{await onSave(appearancePayload(draft));onClose()}catch(e){setError(typeof e.response?.data?.detail==='string'?e.response.data.detail:(ru?'Не удалось сохранить.':'Could not save.'));setBusy(false)}}
 const textSelected=['quote','name','dates'].includes(selected),fontField=selected==='name'?'font_name':selected==='dates'?'font_dates':'font',sizeField=selected==='name'?'font_size_name':selected==='dates'?'font_size_dates':'font_size',sizeLimits=selected==='name'?[16,72]:selected==='dates'?[10,32]:[16,48]
 const toolbar = <div className="appearance-editor-bar"><div className="appearance-selection-tabs">{(memorial ? kinds.slice(0,3) : kinds).map(k=><button type="button" key={k} aria-pressed={selected===k} onClick={()=>select(k)}>{ru?({name:'Имя',dates:'Даты',quote:'Фраза',flowers:'Цветы',candle:'Свеча'})[k]:k}</button>)}</div><span>{ru?({name:'Имя',dates:'Даты',quote:'Фраза',flowers:'Цветы',candle:'Свеча'}[selected]):selected}</span>{textSelected&&<><label>{ru?'Шрифт':'Font'} <select aria-label={ru?'Шрифт':'Font'} value={draft[fontField]} disabled={busy} onChange={e=>setDraft({...draft,[fontField]:e.target.value})}>{APPEARANCE_FONTS.map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label><label>{ru?'Размер':'Size'} <input aria-label={ru?'Размер шрифта':'Font size'} type="number" min={sizeLimits[0]} max={sizeLimits[1]} value={draft[sizeField]} disabled={busy} onChange={e=>setDraft({...draft,[sizeField]:Math.max(sizeLimits[0],Math.min(sizeLimits[1],+e.target.value))})}/></label></>}{selected==='flowers'&&<><select aria-label={ru?'Вид цветов':'Flower species'} value={draft.flower_type} disabled={busy} onChange={e=>setDraft({...draft,flower_type:e.target.value,flowers:'red_carnations'})}>{FLOWER_TYPES.map(([v,l])=><option key={v} value={v}>{ru?l:v}</option>)}</select><div className="appearance-color-control" role="group" aria-label="Цвет цветов">{FLOWER_COLORS.map(([v,l])=><button type="button" key={v} title={l} aria-label={l} aria-pressed={draft.flower_color===v} style={{backgroundColor:({red:'#8b2527',white:'#f4eee1',yellow:'#e5c960',pink:'#dca5b5',purple:'#a28bbe',blue:'#839dc5'})[v]}} onClick={()=>setDraft({...draft,flower_color:v})}/>)}</div><button type="button" onClick={()=>setDraft({...draft,flowers:draft.flowers==='none'?'red_carnations':'none'})}>{draft.flowers==='none'?(ru?'Показать':'Show'):(ru?'Скрыть':'Hide')}</button></>}{selected==='candle'&&<select aria-label={ru?'Вид свечи':'Candle type'} value={draft.candle} onChange={e=>setDraft({...draft,candle:e.target.value})}>{CANDLE_TYPES.map(([v,l])=><option key={v} value={v}>{l}</option>)}<option value="none">{ru?'Без свечи':'No candle'}</option></select>}<button type="button" onClick={()=>preview(appearanceDefaults(lang))} disabled={busy}>{ru?'Сбросить':'Reset'}</button>{!memorial && !controls && <><button type="button" onClick={onClose} disabled={busy}>{ru?'Отмена':'Cancel'}</button><button type="button" onClick={save} disabled={busy}>{busy?'…':ru?'Сохранить':'Save'}</button>{error&&<span role="alert">{error}</span>}</>}</div>
 // Keep the real cover visible below the sticky navigation, including after scrolling to a preset.
 function revealCover(showDecorations = false){
   const hero = memorial ? stage.current : stage.current?.closest('.memorial-hero')
   if (!hero) return
   const top = Math.max(0, hero.closest('.layout')?.querySelector('.header')?.getBoundingClientRect().bottom || 0)
   const rect = hero.getBoundingClientRect()
   if (rect.top < top || rect.bottom > window.innerHeight) {
     const offset = showDecorations && rect.height > window.innerHeight - top
       ? rect.bottom - window.innerHeight
       : rect.top - top
     window.scrollBy({top: offset, behavior: 'instant'})
   }
 }
 useEffect(() => {
   const frame = requestAnimationFrame(() => revealCover())
   return () => cancelAnimationFrame(frame)
 }, [])
 function preview(next){
   setDraft(next)
   select(null)
   requestAnimationFrame(() => revealCover(true))
 }
 const panel = <section className="decor-panel">
   {memorial && <ThemePicker {...{memorial, draft, preview, ru, busy}}/>}
   {memorial ? <>
     {!draft.scene && <Ornaments draft={draft} preview={preview} ru={ru} busy={busy}/>}
     <details onToggle={event => select(event.currentTarget.open ? 'quote' : null)}>
       <summary>{ru ? 'Семейная фраза и шрифты' : 'Family words and typography'}</summary>
       <textarea className="cover-quote-input" aria-label={ru?'Семейная фраза':'Family words'} maxLength={160} value={draft.quote} disabled={busy} onChange={event => setDraft({...draft, quote:event.target.value})}/>
       {toolbar}
     </details>
   </> : <>
   <h3>{ru ? 'Цветы и свеча' : 'Flowers and candle'}</h3>
   <p>{ru ? 'Посмотрите, как сочетаются цветы и свеча. Имя, даты и ваши слова останутся прежними.' : 'Preview flowers and a candle. Your text and dates stay the same.'}</p>
   <div className="decor-grid">
     {decorationSets.map(set => {
       const [id, label, english, type, color, candle] = set
       const matches = draft.candle === candle && (type ? draft.flowers !== 'none' && draft.flower_type === type && draft.flower_color === color : draft.flowers === 'none')
       return <button type="button" key={id} disabled={busy} aria-pressed={matches} onClick={() => preview(value => applyDecoration(value, set))}>
         <span className="decor-sample" aria-hidden="true">{type && <FlowerArtwork type={type} color={color}/>}<MemorialCandle variant={candle}/></span>
         <span>{ru ? label : english}</span>
       </button>
     })}
   </div>
   <details onToggle={event => select(event.currentTarget.open ? 'quote' : null)}><summary>{ru ? 'Настроить текст, цветы и свечу вручную' : 'Customize text, flowers and candle'}</summary>{memorial && <textarea className="cover-quote-input" aria-label={ru?'Семейная фраза':'Family words'} maxLength={160} value={draft.quote} disabled={busy} onChange={event => setDraft({...draft, quote:event.target.value})}/>}{toolbar}</details>
   </>}
   <div className="decor-actions">
     <button type="button" className="btn btn-primary" onClick={save} disabled={busy}>{busy ? '…' : ru ? 'Сохранить оформление' : 'Save decorations'}</button>
     <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>{ru ? 'Отмена' : 'Cancel'}</button>
     {previous !== undefined && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => preview(normalizeAppearance(previous,lang))}>{ru ? 'Показать предыдущий вариант' : 'Preview previous version'}</button>}
   </div>
   {error && <p role="alert">{error}</p>}
 </section>
 if (memorial) return <>
   <div ref={stage} className="cover-preview">
     <ThemedMemorial {...{memorial, name, dates, lang}} settings={draft} preview/>
   </div>
   {panel}
 </>
 return <div className={`appearance-inline-editor${mobile?' appearance-mobile':''}`} ref={stage} role="region" aria-label={ru?'Редактор оформления':'Appearance editor'} onPointerMove={move} onPointerUp={()=>{drag.current=null;setGuides([])}} onPointerCancel={()=>{drag.current=null;setGuides([])}}>{guides.map((g,i)=><div key={i} className={`appearance-guide appearance-guide-${g.axis}`} style={g.axis==='x'?{left:`${g.value*100}%`}:{top:`${g.value*100}%`}}/>)}{kinds.map(kind=>{const f=fontInfo(draft,kind);return <div key={kind} data-kind={kind} tabIndex={selected===kind?0:-1} className={`appearance-edit-item appearance-edit-${kind}${selected===kind?' selected':''}`} style={{'--identity-width':`${layout[kind].width||285}px`,'--quote-width':`${layout[kind].width||245}px`,'--identity-font':`${layout[kind].font||48}px`,left:`${layout[kind].x*100}%`,top:`${layout[kind].y*100}%`,transform:`translate(-50%,-50%) scale(${layout[kind].scale})`}} onPointerDown={e=>begin(e,kind)} onFocus={()=>{}} onKeyDown={e=>{if(kind!==selected)return;const delta=e.shiftKey?.03:.01,changes={ArrowLeft:{x:layout[kind].x-delta},ArrowRight:{x:layout[kind].x+delta},ArrowUp:{y:layout[kind].y-delta},ArrowDown:{y:layout[kind].y+delta}};if(changes[e.key]&&!e.target.closest('textarea')){e.preventDefault();position(kind,changes[e.key],true)}}}>
 {kind==='quote' && selected!=='quote'
   ? <p className={`appearance-editable-quote appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{draft.quote}</p>
   : kind==='quote'?<textarea aria-label={ru?'Семейная фраза':'Family words'} maxLength={160} value={draft.quote} className={`appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}} onChange={e=>setDraft({...draft,quote:e.target.value})}/>:kind==='name'?<p className={`appearance-editor-name appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{name}</p>:kind==='dates'?<p className={`appearance-editor-dates appearance-font-${f.font}`} style={{fontSize:f.size,'--text-size':`${f.size}px`}}>{dates|| (ru?'Даты не указаны':'No dates')}</p>:kind==='flowers'?draft.flowers==='none'?selected==='flowers'&&<span>{ru?'Без цветов':'No flowers'}</span>:<FlowerArtwork type={draft.flower_type} color={draft.flower_color}/>:draft.candle==='none'?selected==='candle'&&<span>{ru?'Без свечи':'No candle'}</span>:<MemorialCandle variant={draft.candle}/>}
 {kind==='quote'&&selected===kind&&<span className="appearance-drag-label">{ru?'Переместить':'Move'}</span>}<span role="slider" tabIndex={0} aria-label={ru?'Размер элемента':'Element size'} aria-valuemin={.5} aria-valuemax={10} aria-valuenow={layout[kind].scale} className="appearance-resize" onPointerDown={e=>{e.stopPropagation();begin(e,kind,true)}} onKeyDown={e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.stopPropagation();e.preventDefault();position(kind,{scale:Math.max(.5,Math.min(10,layout[kind].scale+(e.key==='ArrowRight'?.1:-.1)))})}}}>↘</span></div>})}
 {['flowers','candle'].includes(selected)&&!mobile&&<div className="appearance-cycle"><button type="button" aria-label={ru?'Предыдущий вариант':'Previous variant'} onClick={()=>cycle(selected,-1)}>‹</button><span>{selected==='flowers'?flowerLabel(draft.flower_type,draft.flower_color,lang):candleLabel(draft.candle,lang)}</span><button type="button" aria-label={ru?'Следующий вариант':'Next variant'} onClick={()=>cycle(selected,1)}>›</button></div>}{controls ? createPortal(panel,controls) : toolbar}</div>
}
