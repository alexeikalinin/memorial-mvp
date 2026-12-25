import { useLanguage } from '../contexts/LanguageContext'
import './MemorialActions.css'

const actions = [
  ['media', 'Посмотреть фотографии', 'View photos', 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'],
  ['memories', 'Воспоминания', 'Memories', 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
  ['chat', 'Поговорить', 'Start a chat', 'M21 11a9 8 0 0 1-9 8q-2 0-4-.8L3 21l1.5-5.5A9 8 0 1 1 21 11ZM8 10h8m-8 4h5'],
  ['family', 'Семейное дерево', 'Family tree', 'M9 2h6v5H9zM3 17h6v5H3zM15 17h6v5h-6zM12 7v5M6 17v-5h12v5'],
  ['share', 'Поделиться', 'Share', 'M9 10.5l6-4M9 13.5l6 4M9 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M21 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0'],
]

export default function MemorialActions({ chat=true, active, onSelect, onShare, showFamily = false, hasPhotos = true, pending = 0, children }) {
  const { lang } = useLanguage()
  const en = lang === 'en'
  return (
    <nav className="memorial-shortcuts" aria-label={en ? 'Memorial sections' : 'Разделы мемориала'}>
      <div className="memorial-shortcuts-grid">
        {actions.map(([key, ru, english, path]) => {
          if ((key==='chat'&&!chat)||(key === 'family' && !showFamily) || (key === 'share' && !onShare) || (key === 'media' && !hasPhotos)) return null
          return (
            <button type="button" key={key} data-tour={`tab-${key}`}
              aria-pressed={key === 'share' ? undefined : key === active}
              aria-haspopup={key === 'share' ? 'dialog' : undefined}
              onClick={key === 'share' ? onShare : () => onSelect(key)}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.65" aria-hidden="true"><path d={path} /></svg>
              <span>{en ? english : ru}
                {key === 'memories' && pending > 0 && <small>{en ? 'For review' : 'На проверке'} · {pending}</small>}
              </span>
            </button>
          )
        })}
      </div>
      {children}
    </nav>
  )
}
