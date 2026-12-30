import MemorialDialog from './MemorialDialog'
import { useCallback, useEffect, useRef, useState } from 'react'
import apiClient from '../api/client'
import { getVisitorId } from '../utils/visitorIdentity'
import { FLOWER_TYPES, FLOWER_COLORS, CANDLE_TYPES, FlowerArtwork, MemorialCandle, signDescription } from './MemorialAppearance'
import './MemorialSigns.css'

export function MemorialSigns({ memorialId, lang, onChange }) {
  const [items, setItems] = useState([])
  const [showVisitors, setShowVisitors] = useState(false)
  const [choice, setChoice] = useState(null)
  const [name, setName] = useState('')
  const [comment, setComment] = useState('')
  const [flowerType, setFlowerType] = useState('lilies')
  const [flowerColor, setFlowerColor] = useState('white')
  const [candle, setCandle] = useState('lantern')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const requestVersion = useRef(0)
  const picker = useRef(null)
  const ru = lang === 'ru'

  const load = useCallback(async () => {
    const version = requestVersion.current
    try {
      const { data } = await apiClient.get(`/memorials/${memorialId}/signs`)
      if (version !== requestVersion.current) return
      setLoadError(''); setItems(data.items); onChange?.(data)
    } catch {
      if (version === requestVersion.current) setLoadError(ru ? 'Не удалось обновить знаки памяти.' : 'Could not refresh signs.')
    }
  }, [memorialId, onChange, ru])
  useEffect(() => {
    const version = ++requestVersion.current
    setItems([]); setConfirmation(''); load()
    const timer = setInterval(load, 60000)
    return () => { requestVersion.current = version + 1; clearInterval(timer) }
  }, [load])
  useEffect(() => {
    if (!choice) return
    const update = () => {
      const viewport = window.visualViewport
      picker.current?.style.setProperty('--signs-vp-height', `${viewport?.height || innerHeight}px`)
      picker.current?.style.setProperty('--signs-vp-center', `${(viewport?.offsetTop || 0) + (viewport?.height || innerHeight) / 2}px`)
    }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    update()
    window.visualViewport?.addEventListener('resize', update)
    window.visualViewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      document.body.style.overflow = previousOverflow
      window.visualViewport?.removeEventListener('resize', update)
      window.visualViewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [choice])
  function close() { picker.current?.close(); setChoice(null) }
  function open(kind) { setChoice(kind); setError(''); setConfirmation(''); picker.current.showModal() }
  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true); setError('')
    try {
      const { data } = await apiClient.post(`/memorials/${memorialId}/signs`, {
        kind: choice, variant: choice === 'candle' ? candle : flowerType,
        ...(choice === 'flowers' ? { flower_type: flowerType, flower_color: flowerColor } : {}),
        display_name: name.trim(), comment: comment.trim(),
      }, { headers: { 'X-Memorial-Visitor': getVisitorId('memorialVisitor') } })
      const updatedItems = [data, ...items.filter(item => item.id !== data.id)]
      setItems(updatedItems)
      onChange?.({ items: updatedItems, candle_lit: updatedItems.some(item => item.kind === 'candle') })
      setConfirmation(data.already_active
        ? (ru ? 'Ваш знак памяти обновлён. Срок остаётся прежним — 24 часа с первого действия.' : 'Your sign has been updated. It still expires 24 hours after the first action.')
        : (choice === 'candle' ? (ru ? 'Свеча зажжена. Спасибо за вашу память.' : 'Your candle is lit. Thank you for remembering.') : (ru ? 'Цветы оставлены. Спасибо за вашу память.' : 'Your flowers have been placed. Thank you for remembering.')))
      close()
      await load()
    } catch (e) {
      setError(typeof e.response?.data?.detail === 'string' ? e.response.data.detail : (ru ? 'Не удалось оставить знак памяти. Попробуйте ещё раз.' : 'Could not leave a sign. Please retry.'))
    } finally { setBusy(false) }
  }
  const visibleItems = [...items.filter(item => item.kind === 'candle').slice(0, 3), ...items.filter(item => item.kind === 'flowers').slice(0, 3)]
  return <section className="memorial-signs">
    <div className="memorial-signs-actions">
      <button type="button" onClick={() => open('candle')}><MemorialCandle variant="lantern"/>{ru ? 'Зажечь свечу' : 'Light a candle'}</button>
      <button type="button" onClick={() => open('flowers')}><FlowerArtwork type="lilies" color="white"/>{ru ? 'Оставить цветы' : 'Leave flowers'}</button>
      <span>{ru ? 'На 24 часа' : 'For 24 hours'}</span>
    </div>
    {confirmation && <p role="status" className="signs-confirmation">{confirmation}</p>}
    {loadError && <p role="alert">{loadError} <button type="button" onClick={load}>{ru ? 'Повторить' : 'Retry'}</button></p>}
    <div className="memorial-visitor-signs" aria-label={ru ? 'Оставленные знаки памяти' : 'Signs of remembrance'}>
      {visibleItems.map(item => <button type="button" key={item.id} onClick={() => setShowVisitors(true)} className={`visitor-sign visitor-${item.kind}`} title={signDescription(item, lang)} aria-label={signDescription(item, lang)}>
        {item.kind === 'flowers' ? <FlowerArtwork type={item.flower_type || 'carnations'} color={item.flower_color || 'red'} /> : <MemorialCandle variant={item.variant} />}
        <span className="visitor-tooltip">{signDescription(item, lang)}<br />{item.comment && <>{item.comment}<br /></>}{new Date(item.created_at).toLocaleString(ru ? 'ru-RU' : 'en-US')}<br />{ru ? 'До' : 'Until'} {new Date(item.expires_at).toLocaleString(ru ? 'ru-RU' : 'en-US')}</span>
      </button>)}
      {!!items.length && <button className="visitor-list-button" type="button" onClick={() => setShowVisitors(true)}>
        {ru ? 'Кто оставил знаки' : 'View visitors'} · {items.length}
      </button>}
      {showVisitors && <SignList items={items} lang={lang} onClose={() => setShowVisitors(false)} />}
    </div>
    <dialog ref={picker} className="signs-dialog signs-picker" aria-labelledby="signs-title" onClose={() => setChoice(null)} onCancel={event => { if (busy) event.preventDefault(); else setChoice(null) }}>
      <form className="signs-form" onSubmit={submit}>
        <header className="signs-dialog-header"><h2 id="signs-title">{choice === 'candle' ? (ru ? 'Зажечь свечу' : 'Light a candle') : (ru ? 'Оставить цветы' : 'Leave flowers')}</h2><button type="button" disabled={busy} onClick={close} aria-label={ru ? 'Закрыть' : 'Close'}>×</button></header>
        <div className="signs-dialog-body">
          <p>{ru ? 'Знак будет виден 24 часа. Вы можете изменить выбор, не продлевая этот срок. Имя и комментарий увидят другие посетители.' : 'Your sign stays visible for 24 hours. You can change your choice without extending this period. Your name and comment are public.'}</p>
          {choice === 'flowers' ? <div>
            <div className="gift-colors" role="group" aria-label={ru ? 'Оттенок' : 'Colour'}>
              {FLOWER_COLORS.map(([color,title],i)=><button type="button" key={color} title={ru?title:color}
                aria-label={ru?title:color} aria-pressed={color===flowerColor} disabled={busy}
                style={{'--petal':['#b72741','#fffdf1','#f0c458','#f7a6bb','#ab87cc','#8cb2e0'][i]}}
                onClick={()=>setFlowerColor(color)}/>)}
            </div>
            <div className="signs-variant-grid" role="group" aria-label={ru ? 'Вид цветов' : 'Flowers'}>
            {FLOWER_TYPES.map(([type,label])=><button type="button" key={type} className="signs-variant-tile"
              aria-pressed={flowerType===type} disabled={busy} onClick={()=>setFlowerType(type)}>
              <FlowerArtwork type={type} color={flowerColor}/><span>{ru?label:type}</span></button>)}</div>
          </div> : <div className="signs-variant-grid" role="group" aria-label={ru ? 'Все свечи' : 'All candles'}>{CANDLE_TYPES.map(([variant, label]) => <button type="button" key={variant} className="signs-variant-tile" aria-pressed={candle === variant} disabled={busy} onClick={() => setCandle(variant)}><MemorialCandle variant={variant} /><span>{ru ? label : variant.replaceAll('_', ' ')}</span></button>)}</div>}
          <div className={`signs-choice-preview signs-choice-preview-${choice}`}>{choice === 'flowers' ? <FlowerArtwork type={flowerType} color={flowerColor} /> : <MemorialCandle variant={candle} />}</div>
          <label htmlFor="sign-name">{ru ? 'Ваше имя (необязательно)' : 'Your name (optional)'}</label><input id="sign-name" maxLength={80} value={name} onChange={event => setName(event.target.value)} disabled={busy} />
          <label htmlFor="sign-comment">{ru ? 'Комментарий (необязательно)' : 'Comment (optional)'}</label><textarea id="sign-comment" maxLength={500} value={comment} onChange={event => setComment(event.target.value)} disabled={busy} /><small>{comment.length} / 500</small>
        </div>
        <footer className="signs-dialog-footer">{error && <p role="alert">{error}</p>}<div><button type="button" onClick={close} disabled={busy}>{ru ? 'Отмена' : 'Cancel'}</button><button type="submit" disabled={busy}>{busy ? (ru ? 'Сохраняем…' : 'Saving…') : (ru ? 'Оставить знак памяти' : 'Leave a sign')}</button></div></footer>
      </form>
    </dialog>
  </section>
}
function SignList({items, lang, onClose, total = items.length, history = false, children}) {
  const ru = lang === 'ru'
  const title = history ? (ru ? 'Знаки памяти' : 'Signs of remembrance') : (ru ? 'Кто оставил знаки' : 'Visitors')
  return <MemorialDialog className="sign-history" title={title} closeLabel={ru ? 'Закрыть' : 'Close'} onClose={onClose}>
    <p className="sign-summary">{history ? (ru ? 'За всё время' : 'All time') : (ru ? 'За последние 24 часа' : 'Last 24 hours')} · {total}</p>
    <ul className="sign-entries">
      {items.map(item => <li key={item.id}>
        <div className="sign-author">
          <strong>{item.display_name || (ru ? 'Анонимный посетитель' : 'Anonymous visitor')}</strong>
          <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString(ru ? 'ru-RU' : 'en-US', {dateStyle:'medium',timeStyle:'short'})}</time>
        </div>
        <div className="sign-type">{signDescription(item,lang).split('. ')[0]}
          {history && (Date.parse(item.expires_at) > Date.now() ? (ru ? ' · Активно' : ' · Active') : (ru ? ' · Завершено' : ' · Expired'))}
        </div>
        {item.comment && <p>{item.comment}</p>}
      </li>)}
    </ul>
    {children}
  </MemorialDialog>
}

export function MemorialSignsJournal({memorialId, lang, onClose}) {
  const ru = lang === 'ru'
  const [data, setData] = useState({items:[],total:0})
  const [offset, setOffset] = useState(0)
  const [status, setStatus] = useState('loading')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let active = true
    setStatus('loading')
    apiClient.get(`/memorials/${memorialId}/signs/journal`, {params:{offset,limit:100}}).then(({data: page}) => {
      if (!active) return
      setData(prev => ({items: offset ? [...prev.items, ...page.items] : page.items, total:page.total}))
      setStatus('ready')
    }).catch(() => { if (active) setStatus('error') })
    return () => { active = false }
  }, [memorialId,offset,retry])
  return <SignList {...data} history lang={lang} onClose={onClose}>
    {status === 'loading' && <p role="status">{ru ? 'Загрузка…' : 'Loading…'}</p>}
    {status === 'error' && <button className="btn" onClick={() => setRetry(n => n+1)}>{ru ? 'Повторить загрузку' : 'Retry'}</button>}
    {status === 'ready' && !data.total && <p>{ru ? 'Пока нет знаков памяти.' : 'No signs yet.'}</p>}
    {status === 'ready' && data.total > data.items.length && <button className="btn" onClick={() => setOffset(data.items.length)}>{ru ? 'Показать ещё' : 'Show more'}</button>}
  </SignList>
}
