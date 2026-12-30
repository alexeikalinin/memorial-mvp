import { applyTheme } from '../utils/decorationSets'
import { useEffect, useId, useRef, useState } from 'react'
import { memorialsAPI } from '../api/client'
import ApiMediaImage from './ApiMediaImage'
import './MemorialCover.css'
import scenes from '../assets/scenes/scenes.json'

const sceneUrl = id => new URL(`../assets/scenes/${id}.webp`, import.meta.url).href
// Flame centres in percent of each square photograph (x, y, height).
const lights = {
  autumn:[[51.5,70.7,5]], cornflowers:[[82.3,81.6,3]], dawn:[[81,61,5]],
  eternal:[[49.4,76.6,4]], garden:[[39,83,0],[52,79,0],[66,83,0]],
  heritage:[[19.4,51,4]], lavender:[[76.8,63,6]], light:[[74.2,69,5]],
  porcelain:[[74,78.5,3],[84,81,2]], sun:[[75.5,64,5]], velvet:[[79,79,4]], winter:[[73.7,62,4]]
}

function SceneLight({id}) {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const image = new Image()
    image.onload = () => setReady(true)
    image.src = sceneUrl(id)
    return () => { image.onload = null }
  }, [id])
  return <div className="still-life" aria-hidden="true">
    <div className="scene-wicks">
      {ready && lights[id]?.map(([x,y,h],i)=><i key={x} className={h ? 'wick' : 'wick diffuse'}
      style={{left:x+'%',top:y+'%',height:(h || 5)+'%',animationDelay:(-.37*i)+'s'}}/>)}
    </div>
  </div>
}
const titles = ['Light of memory','Eternal light','Garden of memories','Family heirloom','Cornflowers','Velvet roses','Sun at home','Blue porcelain','Lavender','Amber autumn','Quiet winter','At dawn']


const themes = [
  ['album', 'Семейные фотографии', 'Family photos'],
  ['portrait', 'Портрет', 'Portrait'],
  ['family', 'Семейный кадр', 'Family moment'],
]

export function ThemePicker({ memorial, draft, preview, ru, busy }) {
  const [photos, setPhotos] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (draft.scene || draft.theme !== 'family') return
    let active = true
    setFailed(false)
    memorialsAPI.getMedia(memorial.id).then(({ data }) => {
      if (active) setPhotos(data.filter(photo => photo.media_type === 'photo'))
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [memorial.id, draft.theme, draft.scene])

  return <>
    <div className="scene-choices">
      {[false,true].map(premium => <section key={String(premium)}>
        <h3>{premium ? (ru ? 'Премиум · примерка' : 'Premium preview') : (ru ? 'Бесплатно' : 'Free')}</h3>
        <div>{scenes.map((item,index) => item.premium === premium && (
          <button type="button" key={item.id} disabled={busy} aria-pressed={draft.scene === item.id}
            onClick={() => preview({...draft, scene:item.id})}>
            <img src={sceneUrl(item.id)} alt=""/>{ru ? item.title : titles[index]}
          </button>
        ))}</div>
      </section>)}
    </div>
    <h3>{ru ? 'Своя композиция' : 'Custom cover'}</h3>
    <p>{ru ? 'Выберите основу ниже, чтобы составить свой букет и подобрать свечу. В готовых сценах цветы и свечи сняты вместе.' : 'Choose a base below to pair flowers with a candle. Preset scenes have fixed arrangements.'}</p>
    <div className="cover-themes" role="group" aria-label={ru ? 'Стиль обложки' : 'Cover style'}>
      {themes.map(([theme, title, english]) =>
        <button type="button" key={theme} disabled={busy} aria-pressed={!draft.scene && draft.theme === theme}
          onClick={() => preview({...applyTheme(draft, theme), scene:null})}>{ru ? title : english}</button>)}
    </div>
    {!draft.scene && draft.theme === 'family' && <div className="cover-photos">
      <strong>{ru ? 'Семейный снимок' : 'Family photograph'}</strong>
      {failed ? <p role="alert">{ru ? 'Не удалось загрузить фотографии' : 'Could not load photos'}</p>
        : !photos ? '…' : !photos.length ? <p>{ru ? 'Сначала добавьте снимок в раздел «Фото».' : 'Add a picture to Photos first.'}</p>
        : <div>
          <button type="button" disabled={busy} aria-pressed={!draft.family_photo_id}
            onClick={() => preview({ ...draft, family_photo_id: null })}>{ru ? 'Без фото' : 'No photo'}</button>
          {photos.map(photo => <button key={photo.id} type="button" disabled={busy}
            aria-pressed={photo.id === draft.family_photo_id}
            onClick={() => preview({ ...draft, family_photo_id: photo.id })}>
            <ApiMediaImage mediaId={photo.id} thumbnail="small" alt={photo.file_name} />
          </button>)}
        </div>}
    </div>}
  </>
}

export default function MemorialCover({ memorial, name, dates, settings, editPhoto, children, lang, expanded=false }) {
  const bouquetFilter = useId()
  const dialog = useRef(null)
  const [open, setOpen] = useState(false)
  const label = lang === 'en' ? 'View cover fullscreen' : 'Обложка во весь экран'
  const { theme, quote, font, font_name, font_dates, font_size, font_size_name, font_size_dates, family_photo_id } = settings
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')
  const scene = scenes.find(item => item.id === settings.scene)
  const familyPhoto = !scene && theme === 'family' && family_photo_id
  const placeholder = <span className="cover-initials">{initials}</span>
  return <section data-tone={!scene && settings.flowers !== "none" ? settings.flower_color : undefined} className={`memory-cover cover-${scene ? 'scene' : theme}`} style={{
    ...(scene && {'--scene-image':`url("${sceneUrl(scene.id)}")`, '--scene-bg':scene.bg, '--scene-ink':scene.ink,
      '--scene-frame':'50%'}),
    '--name-scale': font_size_name / 48, '--date-scale': font_size_dates / 16, '--quote-scale': font_size / 28,
  }}>
    <div className="cover-content">
      <div className="cover-photo">
        {memorial.cover_photo_id ? <ApiMediaImage key={memorial.cover_photo_id}
          mediaId={memorial.cover_photo_id} eager loading="eager" alt={name}
          portrait={memorial.portrait_settings?.cover?.crop
            ? { memorialId: memorial.id, kind: 'cover', version: JSON.stringify(memorial.portrait_settings.cover.crop) }
            : null}
          fallback={placeholder} /> : placeholder}
      </div>
      {editPhoto}
      <div className="cover-identity">
        {scene && <SceneLight key={scene.id} id={scene.id}/>}
        <h1 className={`appearance-font-${font_name}`}>{name}</h1>
        {dates && <p className={`appearance-font-${font_dates}`}>{dates.split('\n').join(' — ')}</p>}
        {quote && <blockquote className={`appearance-font-${font}`}>{quote}</blockquote>}
        {!scene && <>
          {/* Remove the faint matte around cutouts without clipping the petals. */}
          <svg width="0" height="0" aria-hidden="true" style={{position:'absolute'}}>
            <defs><filter id={bouquetFilter}>
              <feComponentTransfer>
                <feFuncA type="linear" slope="1.25" intercept="-0.22" />
              </feComponentTransfer>
            </filter></defs>
          </svg>
          <div className="cover-tributes" style={{'--bouquet-filter':`url("#${bouquetFilter}")`}}>{children}</div>
        </>}
      </div>
      {familyPhoto && <ApiMediaImage key={family_photo_id} mediaId={family_photo_id}
        className="cover-memory" eager loading="eager" thumbnail="large" />}
    </div>
    {!expanded && <>
      <button type="button" className="cover-expand" title={label} aria-label={label} onClick={()=>{setOpen(true);dialog.current.showModal()}}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/></svg>
      </button>
      <dialog className="cover-viewer" aria-label={name} ref={dialog} onClose={()=>setOpen(false)}>
        <button type="button" className="cover-expand" aria-label={lang==='en'?'Close':'Закрыть'} onClick={()=>dialog.current.close()}>×</button>
        {open && <MemorialCover {...{memorial,name,dates,settings,lang}} expanded>{children}</MemorialCover>}
      </dialog>
    </>}
  </section>
}
