import { applyTheme } from '../utils/decorationSets'
import { useEffect, useState } from 'react'
import { memorialsAPI } from '../api/client'
import ApiMediaImage from './ApiMediaImage'
import './MemorialCover.css'

const themes = [
  ['album', 'Семейный альбом', 'Family album'],
  ['portrait', 'Портрет', 'Portrait'],
  ['family', 'Семейный кадр', 'Family moment'],
]

export function ThemePicker({ memorial, draft, preview, ru, busy }) {
  const [photos, setPhotos] = useState(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (draft.theme !== 'family') return
    let active = true
    setFailed(false)
    memorialsAPI.getMedia(memorial.id).then(({ data }) => {
      if (active) setPhotos(data.filter(photo => photo.media_type === 'photo'))
    }).catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [memorial.id, draft.theme])

  return <>
    <div className="cover-themes" role="group" aria-label={ru ? 'Стиль обложки' : 'Cover style'}>
      {themes.map(([theme, title, english]) =>
        <button type="button" key={theme} disabled={busy} aria-pressed={draft.theme === theme}
          onClick={() => preview(applyTheme(draft, theme))}>{ru ? title : english}</button>)}
    </div>
    {draft.theme === 'family' && <div className="cover-photos">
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

export default function MemorialCover({ memorial, name, dates, settings, editPhoto, children }) {
  const { theme, quote, font, font_name, font_dates, font_size, font_size_name, font_size_dates, family_photo_id } = settings
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')
  const familyPhoto = theme === 'family' && family_photo_id
  const placeholder = <span className="cover-initials">{initials}</span>
  return <section className={`memory-cover cover-${theme}`} style={{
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
        <h1 className={`appearance-font-${font_name}`}>{name}</h1>
        {dates && <p className={`appearance-font-${font_dates}`}>{dates.split('\n').join(' — ')}</p>}
        {quote && <blockquote className={`appearance-font-${font}`}>{quote}</blockquote>}
        <div className="cover-tributes">{children}</div>
      </div>
      {familyPhoto && <ApiMediaImage key={family_photo_id} mediaId={family_photo_id}
        className="cover-memory" eager loading="eager" thumbnail="large" />}
    </div>
  </section>
}
