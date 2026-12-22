import { useLanguage } from '../contexts/LanguageContext'
import './MemorialActions.css'

const actions = [
  ['media', 'Посмотреть фотографии', 'View photos', 'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l6-6 5 5 3-3 4 4M17 8.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0'],
  ['memories', 'Читать воспоминания', 'Read memories', 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14'],
  ['add', 'Добавить воспоминание', 'Add a memory', 'M14 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8M17 4l3 3m-12 9 4-1L22 5l-3-3L9 12Z'],
  ['chat', 'Поговорить', 'Start a chat', 'M21 11a9 8 0 0 1-9 8q-2 0-4-.8L3 21l1.5-5.5A9 8 0 1 1 21 11ZM8 10h8m-8 4h5'],
  ['family', 'Семейное дерево', 'Family tree', 'M9 2h6v5H9zM3 17h6v5H3zM15 17h6v5h-6zM12 7v5M6 17v-5h12v5'],
]

export default function MemorialActions({ active, onSelect, canAdd, showFamily = false, hasPhotos = true, pending = 0, children }) {
  const { lang } = useLanguage()
  const en = lang === 'en'
  return (
    <nav className="memorial-shortcuts" aria-label={en ? 'Memorial sections' : 'Разделы мемориала'}>
      <div className="memorial-shortcuts-grid">
        {actions.map(([key, ru, english, path]) => {
          if ((key === 'family' && !showFamily) || (key === 'add' && !canAdd) || (key === 'media' && !hasPhotos)) return null
          return (
            <button type="button" key={key} data-tour={`tab-${key}`}
              aria-pressed={key === active} onClick={() => onSelect(key)}>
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
