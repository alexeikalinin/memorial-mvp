import { createPortal } from 'react-dom'
import { useState } from 'react'
import './PrintQR.css'

export default function PrintQR({name,url,src,lang}) {
  const ru=lang==='ru'
  const [ink,setInk]=useState(false)
  const card=<article className={'qr-keepsake'+(ink?' night':'')}>
    <small>vspomin.ai</small><h2>{name}</h2><img src={src} alt="QR"/>
    <p>{ru?'Семейные истории и воспоминания':'Family stories and memories'}</p><small>{url}</small>
  </article>
  return <details className="qr-print-options"><summary>{ru?'Карточка для печати':'Printable card'}</summary>
    {card}
    <button className="btn" aria-pressed={ink} onClick={()=>setInk(v=>!v)}>{ru?(ink?'Светлый фон':'Тёмный фон'):(ink?'Light':'Dark')}</button>
    <button className="btn" onClick={()=>window.print()}>{ru?'Печать / PDF':'Print / PDF'}</button>
    {createPortal(<div className="qr-paper">{card}</div>,document.body)}
  </details>
}
