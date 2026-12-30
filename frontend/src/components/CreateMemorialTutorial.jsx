import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { authAPI } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../contexts/LanguageContext'
import chapters from '../locales/cinema.json'
import english from '../locales/cinema-en.json'
import logo from '../assets/brand-flame-light-static.svg'
import './CreateMemorialTutorial.css'

const photos = import.meta.glob('../assets/cinema/*.webp', { eager: true, import: 'default' })
const photo = i => photos[`../assets/cinema/${i}.webp`]
const last = chapters.length - 1

function Arrow() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16m-7-7 7 7-7 7"/></svg>
}

export default function CreateMemorialTutorial({ onClose, inForm = false, replay = false }) {
  const { lang, t } = useLanguage()
  const en = lang === 'en'
  const { user } = useAuth()
  const navigate = useNavigate()
  const dialog = useRef(null)
  const progress = useRef(null)
  const hold = useRef(null)
  const [step, setStep] = useState(0)
  const [paused, setPaused] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [holding, setHolding] = useState(false)
  const [hidden, setHidden] = useState(document.hidden)
  const [loaded, setLoaded] = useState(-1)
  const [, title, accent, text] = (en ? english : chapters)[step]
  const duration = Math.max(8500, 2400 + [title,accent,text].join(' ').split(/\s+/).length * 390)
  const playing = !paused && !holding && !hidden && loaded === step
  const shift = delta => setStep(i => Math.max(0, Math.min(last, i + delta)))

  const closing = useRef(false)
  async function close() {
    if (closing.current) return false
    closing.current = true
    if (user?.id && !user.intro_seen) {
      try { sessionStorage.setItem(`album-guide:${user.id}`, '1') } catch { /* Optional. */ }
      try { await authAPI.markIntroSeen() } catch { /* Keep the local dismissal when offline. */ }
    }
    if (!dialog.current) return false
    onClose()
    return true
  }

  useEffect(() => {
    const node = dialog.current
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    node.showModal()
    const visibility = () => {
      setHidden(document.hidden)
      setHolding(false)
      hold.current = null
    }
    document.addEventListener('visibilitychange', visibility)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      node.close()
      document.body.style.overflow = previous
    }
  }, [])

  const elapsed = useRef(0)
  useEffect(() => {
    elapsed.current = 0
    progress.current.style.transform = 'scaleX(0)'
    if (step < last) new Image().src = photo(step + 1)
  }, [step])
  useEffect(() => {
    if (!playing) return
    let frame
    const start = performance.now() - elapsed.current
    function tick(now) {
      elapsed.current = Math.max(0,now-start)
      progress.current.style.transform = `scaleX(${Math.min(1,elapsed.current/duration)})`
      if (elapsed.current < duration) frame = requestAnimationFrame(tick)
      else if (step < last) setStep(step + 1)
      else setPaused(true)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [step, playing, duration])

  function toggle() {
    if (step === last && elapsed.current >= duration) setStep(0)
    setPaused(value => !value)
  }
  async function finish() {
    if (await close() && !inForm) navigate('/memorials/new')
  }
  function cancelTouch() {
    hold.current = null
    setHolding(false)
  }
  function press(e) {
    if (hold.current || !e.isPrimary || e.button !== 0 || e.target.closest('button')) return
    e.currentTarget.setPointerCapture(e.pointerId)
    hold.current = { x:e.clientX, y:e.clientY, id:e.pointerId, time:performance.now() }
    setHolding(true)
  }
  function release(e) {
    const start = hold.current
    if (!start || start.id !== e.pointerId) return
    cancelTouch()
    const dx = e.clientX - start.x, dy = e.clientY - start.y
    if (Math.abs(dx) > Math.max(38, Math.abs(dy)*1.3)) shift(dx < 0 ? 1 : -1)
    else if (performance.now()-start.time < 310 && Math.hypot(dx,dy) < 14) {
      const rect = e.currentTarget.getBoundingClientRect()
      shift(start.x-rect.left < rect.width*.38 ? -1 : 1)
    }
  }
  const label = step ? t('tutorial.step_label',{ n:step,total:last }) : (en ? 'Remember' : 'Вспоминай')
  const restart = step === last && paused && elapsed.current >= duration
  return <dialog ref={dialog} className="tutorial-card cinema" aria-labelledby="cinema-title"
    onCancel={event => { event.preventDefault(); close() }} onKeyDown={e=>{
      if (e.metaKey || e.altKey || e.ctrlKey) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault()
        shift(e.key === 'ArrowLeft' ? -1 : 1)
      }
    }} onClick={e=>{if(e.target===dialog.current)close()}}>
    <div className="cinema-screen" style={{'--duration':duration+'ms','--motion':playing?'running':'paused'}}
      onPointerDown={press} onPointerUp={release} onPointerCancel={cancelTouch}
      onLostPointerCapture={cancelTouch} onContextMenu={e=>e.preventDefault()}>
      <div className="cinema-scene" aria-hidden="true">
        <img key={step} src={photo(step)} alt="" draggable="false" onLoad={()=>setLoaded(step)} onError={()=>setLoaded(step)}/>
      </div>
      <div className="cinema-header">
        <div key={step} className="cinema-meter" aria-hidden="true">
          {chapters.map(([name],i)=><b key={name}><i ref={i===step ? progress : null} className={i<step?'past':''}/></b>)}
        </div>
        <div className="cinema-row">
          <img src={logo} alt="vspomin.ai" draggable="false"/>
          <button type="button" className="cinema-pause" onClick={toggle}
            aria-label={restart?(en?'Replay':'Сначала'):paused?(en?'Resume':'Продолжить'):(en?'Pause':'Пауза')}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d={paused?'M4 2v16l14-8z':'M4 2h4v16H4zm8 0h4v16h-4z'}/></svg>
          </button>
          <button type="button" className="tutorial-skip" onClick={replay ? close : finish}>
            {replay ? t('tutorial.close') : t('tutorial.skip')}
          </button>
        </div>
      </div>
      <div className="cinema-story">
        <div aria-live="polite" aria-atomic="true">
          <div key={step} className="cinema-copy">
            <div className="cinema-label">{label}{step===5 && (en?' · Optional':' · Необязательно')}</div>
            <h2 id="cinema-title">{title} <em>{accent}</em></h2>
            <p>{text}</p>
          </div>
        </div>
        <div className="cinema-actions">
          {step>0 && <button type="button" className="tutorial-prev" onClick={()=>shift(-1)} aria-label={t('tutorial.back')}><Arrow/></button>}
          <button type="button" className="tutorial-next" onClick={step===last ? finish : ()=>shift(1)}>
            {step===last?t('tutorial.finish'):step?t('tutorial.next'):(en?'Start':'Начать')}<Arrow/>
          </button>
        </div>
      </div>
    </div>
  </dialog>
}
