import { useEffect, useRef, useState } from 'react'
import { memorialsAPI } from '../api/client'
import { memorialName } from '../utils/memorialName'
import { useLanguage } from '../contexts/LanguageContext'
import PrintQR from './PrintQR'

export default function MemorialShare({ memorial, onClose, onInvite, onAccess }) {
  const { lang, t } = useLanguage()
  const ru = lang === 'ru'
  const dialog = useRef(null)
  const [qr, setQr] = useState('')
  const [error, setError] = useState(false)
  const [status, setStatus] = useState('')
  const { id, is_public: visible } = memorial
  const name = memorialName(memorial)
  const url = new URL(import.meta.env.BASE_URL + 'm/' + id, window.location.origin).href

  useEffect(() => {
    dialog.current.showModal()
  }, [])

  useEffect(() => {
    if (!visible) return
    let disposed = false
    let src
    memorialsAPI.getQR(id).then(({ data }) => {
      if (disposed) return
      src = URL.createObjectURL(data)
      setQr(src)
    }).catch(() => { if (!disposed) setError(true) })
    return () => {
      disposed = true
      if (src) URL.revokeObjectURL(src)
    }
  }, [id, visible])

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
      <h2 id="share-title">{ru ? 'Поделиться' : 'Share'}</h2>
      <p>{name}</p>
      {visible ? <>
        <a className="share-url" href={url}>{url}</a>
        <div className="share-actions">
          <button type="button" className="btn btn-primary" onClick={copy}>{ru ? 'Скопировать ссылку' : 'Copy link'}</button>
          {navigator.share && <button type="button" className="btn btn-secondary" onClick={share}>{ru ? 'Отправить…' : 'Send…'}</button>}
        </div>
        <div role="status">{status}</div>
        {error ? <p role="alert">{t('detail.qr_error')}</p> : !qr ? <p>{t('public.qr_generating')}</p> : <>
          <img className="share-qr" src={qr} alt="QR" />
          <p>{ru ? 'QR-код открывает разговор в мемориале.' : 'The QR code opens the memorial chat.'}</p>
          <a className="btn btn-secondary btn-download-qr" href={qr} download={`memorial_${id}_qr.png`}>{t('public.download_png')}</a>
          <PrintQR name={name} src={qr} url={url + '#chat'} lang={lang}/>
        </>}
      </> : <>
        <p>{ru ? 'Мемориал закрыт. Можно пригласить близкого оставить воспоминание или дать ему доступ к странице.' : 'This memorial is private. Invite someone to contribute a memory or give them access to the page.'}</p>
        <div className="share-actions">
          {onInvite && <button type="button" className="btn btn-primary" onClick={() => { onClose(); onInvite() }}>
            {ru ? 'Пригласить оставить воспоминание' : 'Invite to contribute a memory'}
          </button>}
          {onAccess && <button type="button" className="btn btn-secondary" onClick={() => { onClose(); onAccess() }}>
            {ru ? 'Настроить доступ' : 'Manage access'}
          </button>}
        </div>
      </>}
    </div>
  </dialog>
}
