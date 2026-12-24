import { useEffect, useRef } from 'react'
import './MemorialDialog.css'

export default function MemorialDialog({ title, closeLabel, onClose, className = '', children }) {
  const ref = useRef(null)
  useEffect(() => {
    const node = ref.current
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    node.showModal()
    return () => {
      node.close()
      document.body.style.overflow = previous
    }
  }, [])
  return <dialog ref={ref} className={`memorial-dialog ${className}`} aria-label={title}
    onCancel={onClose} onClick={event => {
      if (event.target !== ref.current) return
      const box = ref.current.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) onClose()
    }}>
    <div className="memorial-dialog-heading">
      <h2>{title}</h2>
      <button type="button" aria-label={closeLabel} onClick={onClose}>×</button>
    </div>
    <div className="memorial-dialog-scroll" tabIndex={0}>{children}</div>
  </dialog>
}
