import { useEffect, useRef, useState } from 'react'
import api from '../api/client'
import { memorialName } from '../utils/memorialName'
import { useLanguage } from '../contexts/LanguageContext'
import PrintQR from './PrintQR'

export default function MemorialShare({ memorial, onClose, onAccess }) {
  const { lang, t } = useLanguage()
  const ru = lang === 'ru'
  const dialog = useRef(null)
  const [attempt, retry] = useState(0)
  const [qr, setQr] = useState('')
  const [error, setError] = useState(false)
  const [status, setStatus] = useState('')
  const { id, is_public: visible } = memorial
  const name = memorialName(memorial)
  const [url,setUrl]=useState('')

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  useEffect(() => {

    let disposed = false
    setError(false);setQr('');setUrl('');setStatus('')
    api.get('/kin/'+id+'/share').then(({data})=>{
      if(!disposed){setUrl(data.link);setQr(data.qr)}
    }).catch(()=>{if(!disposed)setError(true)})
    return ()=>{disposed=true}
  },[id,attempt])

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setStatus(t('public.link_copied'))
    } catch {
      setStatus(ru ? 'Выделите ссылку и скопируйте вручную.' : 'Select the link and copy it manually.')
    }
  }

  async function share() {
    try {
      await navigator.share({ title: name, url })
    } catch (reason) {
      if (reason.name !== 'AbortError') setStatus(ru ? 'Скопируйте ссылку вручную.' : 'Please copy the link manually.')
    }
  }

  return <dialog ref={dialog} className="memorial-share" aria-labelledby="share-title" onClose={onClose}
    onClick={e => { if (e.target === e.currentTarget) dialog.current.close() }}>
    <div>
      <button className="share-close" type="button" aria-label={ru ? 'Закрыть' : 'Close'} onClick={() => dialog.current.close()}>×</button>
      <button type="button" className="hub-pill" onClick={async()=>{
        try{await navigator.clipboard.writeText(String(id));setStatus(ru?'ID скопирован':'ID copied')}catch{setStatus(String(id))}
      }}>ID {id} · {ru?'Скопировать':'Copy'}</button>
      <h2 id="share-title">{ru ? 'Поделиться' : 'Share'}</h2>
      <p>{name}</p>
      {!visible&&<p>{ru?'Закрытый мемориал. Для просмотра нужны права. Пересылка ссылки их не даёт.':'Private memorial. Sharing this link does not grant access.'}</p>}
      <>
        {url&&<>
        <a className="share-url" href={url}>{url}</a>
        <div className="share-actions">
          <button type="button" className="btn btn-primary" onClick={copy}>{ru ? 'Скопировать ссылку' : 'Copy link'}</button>
          {navigator.share && <button type="button" className="btn btn-secondary" onClick={share}>{ru ? 'Отправить…' : 'Send…'}</button>}
        </div>
        </>}
        <div role="status">{status}</div>
        {error ? <div role="alert"><p>{ru?'Не удалось получить ссылку и QR-код. Можно скопировать ID.':'Link and QR unavailable. You can still copy the ID.'}</p><button className="btn btn-secondary" onClick={()=>retry(n=>n+1)}>{ru?'Повторить':'Retry'}</button></div> : !qr ? <p>{t('public.qr_generating')}</p> : <>
          <img className="share-qr" src={qr} alt="QR" />
          <p>{ru ? 'QR-код открывает эту же страницу.' : 'The QR code opens the same page.'}</p>
          <a className="btn btn-secondary btn-download-qr" href={qr} download={`memorial_${id}_qr.png`}>{t('public.download_png')}</a>
          <PrintQR name={name} src={qr} url={url} lang={lang}/>
        </>}
      </>
      {onAccess&&<button className="btn btn-secondary" onClick={()=>{onClose();onAccess()}}>{ru?'Кто может смотреть':'Viewing permissions'}</button>}
    </div>
  </dialog>
}
