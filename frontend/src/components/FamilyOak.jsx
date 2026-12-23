import RelativeCard from './RelativeCard'
import { familyAPI } from '../api/client'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { buildOak, compactName, initialOakFolds, layoutOak, lifeYears, revealOak } from '../utils/familyOak'
import { memorialName, matchesMemorial } from '../utils/memorialName'
import { getSelectedFamilyRelations } from '../utils/familyTreeSelection'
import { kinshipName } from '../utils/familyTreeKinship'
import { useLanguage } from '../contexts/LanguageContext'
import ApiMediaImage from './ApiMediaImage'
import './FamilyOak.css'

function Heart({ former = false, style }) {
  const { lang } = useLanguage()
  const label = former ? (lang === 'en' ? 'Former spouses' : 'Бывшие супруги')
    : (lang === 'en' ? 'Spouses or partners' : 'Супруги или партнёры')
  return <span className={'oak-heart' + (former ? ' former' : '')} role="img" aria-label={label} title={label} style={style}>
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M12 22C9 19 1 14 1 8a6 6 0 0 1 11-3A6 6 0 0 1 23 8c0 6-8 11-11 14Z"/>
      {former && <path d="M13 2 9 10l5 1-4 5 3 6" fill="none" stroke="var(--heart-bg)" strokeWidth="2.6"/>}
    </svg>
  </span>
}

function Portrait({ person }) {
  const mediaId = person.avatar_photo_id || person.cover_photo_id
  const album = !person.portrait_settings?.avatar?.media_id && !person.cover_photo_id
  const fallback = <span className="oak-silhouette" aria-hidden="true" />
  return <span className="oak-photo">{mediaId
    ? <ApiMediaImage key={mediaId} mediaId={mediaId} alt="" fallback={fallback}
        avatarReference={album} portrait={album ? null : { memorialId: person.memorial_id, kind: 'avatar', version: JSON.stringify(person.portrait_settings || {}) }} />
    : fallback}</span>
}

function Person({ person, active, onClick, label }) {
  return <button type="button" className="oak-person" data-deceased={person.death_year ? "true" : undefined} onClick={onClick} aria-pressed={active}
    title={[memorialName(person), label].filter(Boolean).join(' · ')} aria-label={[memorialName(person), lifeYears(person), label].filter(Boolean).join(', ')}>
    <Portrait person={person} />
    <b>{memorialName(person)}{person.is_card && <span className="oak-card-mark" aria-hidden="true"> ◇</span>}</b>
    {active === undefined
      ? <small>{[label, lifeYears(person)].filter(Boolean).join(' · ')}</small>
      : <><small>{lifeYears(person)}</small><span className="oak-kinship">{label}</span></>}
  </button>
}

export default function FamilyOak({ graph, onExpand, onPath, onRefresh, onConvert, selected, labels, onSelect, onOpen, onAdd, fullscreen, onFullscreen, onClassic, startExpanded = false }) {
  const { lang } = useLanguage()
  const t = (ru, en) => lang === 'en' ? en : ru
  const model = useMemo(() => buildOak(graph), [graph])
  const [folded, setFolded] = useState(() => startExpanded ? new Set() : initialOakFolds(model))
  const [rowHeights, setRowHeights] = useState(new Map())
  const layout = useMemo(() => layoutOak(model, folded, rowHeights), [model, folded, rowHeights])
  const generations = useMemo(() => {
    const rows = new Map()
    for (const group of model.ordered) {
      if (!rows.has(group.level)) rows.set(group.level, [])
      rows.get(group.level).push(...group.members)
    }
    return Array.from(rows)
  }, [model])
  const [list, setList] = useState(false)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(null)
  async function expand(node) {
    if (busy) return
    setBusy(node.memorial_id)
    setFailed(null)
    try {
      await onExpand(node.memorial_id)
      const group = model.byPerson.get(String(node.memorial_id))
      setFolded(current => {
        const next = new Set(current)
        next.delete(group.id)
        return next
      })
      onSelect(node.memorial_id)
    } catch { setFailed(node.memorial_id) }
    finally { setBusy(null) }
  }
  function more(node, left) {
    if (!node.has_more || !onExpand) return null
    const label = failed === node.memorial_id ? t('Повторить загрузку', 'Retry loading') : t('Загрузить родных', 'Load relatives')
    return <button type="button" className={left ? 'oak-fold oak-more' : 'oak-primary'} style={{ left }}
      aria-label={label + ' · ' + node.name} title={label} disabled={busy !== null}
      onClick={() => expand(node)}>{busy === node.memorial_id ? '…' : left ? (failed === node.memorial_id ? '↻' : '+') : label}</button>
  }
  const [history, setHistory] = useState([])
  const [zoom, setZoom] = useState(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const search = useRef(null)
  const lastTreePick = useRef(null)
  const keepViewport = useRef(false)
  const view = useRef(null), dialog = useRef(null), drag = useRef(null), anchor = useRef(null)
  const active = model.byPerson.get(String(selected)) || model.root
  const person = active.members.find(p => String(p.memorial_id) === String(selected)) || active.members[0]
  const relations = getSelectedFamilyRelations(graph, selected)
  const fit = Math.min(1.15, size.width / layout.width, size.height / layout.height)
  const scale = zoom ?? Math.max(.8, fit)
  const localResults = query.trim() ? graph.nodes.filter(p => matchesMemorial(p, query) ||
    compactName(p.name).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()) ||
    lifeYears(p).includes(query.trim())) : []
  const [remote, setRemote] = useState(null)
  const [lookupError, setLookupError] = useState(false)
  const pendingPath = useRef(null)
  const results = Array.from(new Map([...(remote?.term === query ? remote.rows : []), ...localResults].map(n => [n.memorial_id, n])).values())
  useEffect(() => {
    setLookupError(false)
    if (!query.trim() || !onPath) return
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const {data} = await familyAPI.treeSearch(graph.root_id, query.trim())
        if (!cancelled && Array.isArray(data)) setRemote({term:query,rows:data})
      } catch { if (!cancelled) setLookupError(true) }
    }, 240)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [query, graph.root_id, !!onPath])
  async function chooseResult(node) {
    if (model.byPerson.has(String(node.memorial_id))) return show(node)
    pendingPath.current = node.memorial_id
    try { await onPath(node.memorial_id) }
    catch { pendingPath.current = null; setLookupError(true) }
  }
  useLayoutEffect(() => {
    if (pendingPath.current == null || !model.byPerson.has(String(pendingPath.current))) return
    const found = graph.nodes.find(n => n.memorial_id === pendingPath.current)
    pendingPath.current = null
    show(found)
  }, [model])
  useEffect(() => {
    if (!query) return
    // WebKit can blur an input without focusing the tapped result button.
    function closeOutside(event) {
      if (!search.current?.contains(event.target)) setQuery('')
    }
    document.addEventListener('pointerdown', closeOutside)
    document.addEventListener('focusin', closeOutside)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      document.removeEventListener('focusin', closeOutside)
    }
  }, [query])

  // Use unscaled DOM heights so long names can wrap without moving adjacent generations.
  useLayoutEffect(() => {
    if (!view.current) return
    const units = [...view.current.querySelectorAll('.oak-unit')]
    function measureRows() {
      const heights = new Map()
      for (const unit of units) {
        const level = Number(unit.dataset.level)
        heights.set(level, Math.max(heights.get(level) || 0, unit.offsetHeight))
      }
      setRowHeights(previous => previous.size === heights.size &&
        [...heights].every(([level, height]) => previous.get(level) === height) ? previous : heights)
    }
    measureRows()
    const observer = new ResizeObserver(measureRows)
    units.forEach(unit => observer.observe(unit))
    return () => observer.disconnect()
  }, [model, folded, list])

  useLayoutEffect(() => {
    const el = view.current
    if (!el) return
    const observer = new ResizeObserver(() => setSize({ width: el.clientWidth, height: el.clientHeight }))
    observer.observe(el)
    return () => observer.disconnect()
  }, [list])

  useLayoutEffect(() => {
    const el = view.current
    if (!el) return
    if (keepViewport.current) {
      keepViewport.current = false
      return
    }
    const point = anchor.current || layout.positions.get(active) || layout.positions.get(model.root)
    if (point) el.scrollTo(point.x * scale - el.clientWidth / 2, point.y * scale - el.clientHeight / 2)
    anchor.current = null
  }, [layout, scale, size, list, active, model])

  function pickCard(node) {
    const id = String(node.memorial_id)
    if (id === lastTreePick.current && id === String(selected)) {
      dialog.current.showModal()
      dialog.current.scrollTop = 0
      return
    }
    lastTreePick.current = id
    if (id !== String(selected)) {
      setHistory(ids => [...ids, selected])
      keepViewport.current = model.byPerson.get(id) !== active
      onSelect(node.memorial_id)
    }
  }

  function show(node, details = true, remember = true) {
    lastTreePick.current = null
    if (remember && String(node.memorial_id) !== String(selected)) setHistory(ids => [...ids, selected])
    setQuery('')
    onSelect(node.memorial_id)
    setFolded(previous => revealOak(model.byPerson.get(String(node.memorial_id)), previous))
    setZoom(null)
    if (!details) {
      dialog.current.close()
      setList(false)
    } else {
      if (!dialog.current.open) dialog.current.showModal()
      dialog.current.scrollTop = 0
    }
  }

  function toggle(group) {
    const next = new Set(folded)
    if (next.has(group.id)) next.delete(group.id)
    else next.add(group.id)
    anchor.current = layoutOak(model, next, rowHeights).positions.get(group)
    setFolded(next)
    setZoom(null)
  }

  function magnify(ratio) {
    const el = view.current
    anchor.current = {
      x: (el.scrollLeft + Math.min(el.clientWidth, layout.width * scale) / 2) / scale,
      y: (el.scrollTop + Math.min(el.clientHeight, layout.height * scale) / 2) / scale,
    }
    setZoom(Math.max(fit, Math.min(2, scale * ratio)))
  }

  const previous = graph.nodes.find(n => String(n.memorial_id) === String(history.at(-1)))
  const profile = <div className="oak-profile">
    <div className="oak-actions">
      <button type="button" disabled={!previous} onClick={() => {
        setHistory(ids => ids.slice(0, -1))
        show(previous, true, false)
      }}>← {t('Назад', 'Back')}</button>
      <button type="button" onClick={() => dialog.current.close()} aria-label={t('Закрыть', 'Close')}>×</button>
    </div>
    <div className="oak-heading"><Portrait person={person} /><div><h3>{memorialName(person)}</h3>{lifeYears(person)}</div></div>
    <div className="oak-actions">
      <button type="button" onClick={() => show(person, false)}>{t('Показать в дереве', 'Show in tree')}</button>
      {more(person)}
      {!person.is_card && onOpen && <button type="button" onClick={onOpen}>{t('Открыть мемориал', 'Open memorial')}</button>}
      {onAdd && <button type="button" className="oak-primary" onClick={() => { dialog.current.close(); onAdd() }}>{t('Добавить родственника', 'Add a relative')}</button>}
    </div>
    {person.is_card && <RelativeCard key={person.memorial_id} person={person} open={onConvert}
      refresh={id => { if (!id) dialog.current.close(); return onRefresh(id) }}/>}
    {[
      [t('Родители', 'Parents'), ['parent', 'step_parent', 'adoptive_parent']],
      [t('Супруги и партнёры', 'Spouses and partners'), ['spouse', 'partner', 'ex_spouse']],
      [t('Братья и сёстры', 'Siblings'), ['sibling', 'half_sibling']],
      [t('Дети', 'Children'), ['child', 'step_child', 'adoptive_child']],
      [t('Другие связи', 'Other relationships'), ['custom']],
    ].map(([title, types]) => {
      const members = relations.filter(r => types.includes(r.type))
      return members.length > 0 && <section key={title}><h4>{title}</h4>
        {members.map(({ node, type, label }) => <Person key={node.memorial_id + type} person={node}
          label={type === 'custom' ? label || title : kinshipName(type, node, lang)} onClick={() => show(node)} />)}
      </section>
    })}
  </div>

  return <section className="oak">
    {(failed || graph.nodes.some(n => n.has_more)) && <div className="oak-hint" role="status">{failed
      ? t('Ветвь не загрузилась. Нажмите ↻ для повтора.', 'Could not load branch. Press ↻ to retry.')
      : list ? t('Откройте карточку, чтобы загрузить родных.', 'Open a card to load relatives.') : t('Кнопка «+» под карточкой загружает следующую ветвь семьи.', 'Use + below a card to load the next branch.')}</div>}
    <div className="oak-bar">
      <div className="oak-search" ref={search}>
        <input type="search" maxLength={255} value={query} onChange={e => setQuery(e.target.value)}
          placeholder={t('Поиск по всему дереву', 'Search entire tree')} aria-label={t('Найти в семье', 'Search family')}
          onKeyDown={e => { if (e.key === 'Escape') setQuery('') }} />
        {query.trim() && <div className="oak-results">{results.length
          ? results.map(p => <Person key={p.memorial_id} person={p} onClick={() => chooseResult(p)} />)
          : lookupError ? t('Поиск недоступен. Повторите запрос.', 'Search unavailable. Try again.') : onPath && remote?.term !== query ? t('Ищем…','Searching…') : t('Совпадений нет', 'No matches')}</div>}
      </div>
      {!list && model.ordered.some(g => g.children.size) && <>
        <button type="button" onClick={() => {
          setFolded(new Set(model.ordered.filter(g => g.children.size).map(g => g.id)))
          setZoom(null)
        }}>{t('Свернуть все', 'Collapse all')}</button>
        <button type="button" onClick={() => { setFolded(new Set()); setZoom(null) }}>{t('Раскрыть все', 'Expand all')}</button>
      </>}
      <div className="oak-modes" role="group" aria-label={t('Вид семьи', 'Family view')}>
        <button type="button" aria-pressed={!list} onClick={() => show(person, false)}>{t('Семейное дерево', 'Family tree')}</button>
        <button type="button" aria-pressed={list} onClick={() => setList(true)}>{t('Список', 'List')}</button>
      </div>
      <button type="button" onClick={onFullscreen} title={fullscreen ? t('Свернуть экран', 'Exit fullscreen') : t('Во весь экран', 'Fullscreen')}>{fullscreen ? '⤡' : '⤢'}</button>
    </div>
    <details className="oak-guide">
      <summary>{t('Обозначения', 'Legend')}</summary>
      <div className="oak-key">
      <span>◇ {t('Личная карточка без мемориала','Private card without a memorial')}</span>
      <span><Heart/>{t('Супруги или партнёры','Spouses or partners')}</span>
      <span><Heart former/>{t('Бывшие супруги','Former spouses')}</span>
      <span><i aria-hidden="true"/>{t('Приглушённый портрет — указан год ухода','Muted portrait — year of death recorded')}</span>
      </div>
      {!list && <p>{t('Нажмите на человека ещё раз, чтобы увидеть его близких.', 'Select the same person again to see their family.')}</p>}
    </details>
    <div className="oak-reference">
      <strong aria-live="polite">{t('Родство относительно', 'Relationships relative to')} · {memorialName(person)}</strong>
    </div>
    {list ? <div className="oak-generations">
      {generations.map(([level, members]) => <section key={level}>
        <h3>{t('Поколение', 'Generation')} {level + 1} <small>· {members.length}</small></h3>
        <div>{members.map(node => <Person key={node.memorial_id} person={node}
          label={node === person ? t('Выбрано', 'Selected') : labels[node.memorial_id]}
          onClick={() => show(node)} />)}</div>
      </section>)}
    </div> : <div className="oak-stage">
      <div className="oak-view" ref={view} onPointerDown={e => {
        if (e.pointerType !== 'mouse' || e.target.closest('button')) return
        const el = e.currentTarget
        drag.current = [el.scrollLeft + e.clientX, el.scrollTop + e.clientY]
        el.setPointerCapture(e.pointerId)
      }} onPointerMove={e => {
        if (drag.current) e.currentTarget.scrollTo(drag.current[0] - e.clientX, drag.current[1] - e.clientY)
      }} onLostPointerCapture={() => { drag.current = null }}>
        <div className="oak-paper" style={{ width: layout.width * scale, height: layout.height * scale,
          top: Math.max(0, (size.height - layout.height * scale) / 2) }}>
          <div className="oak-scene" style={{ transform: 'scale(' + scale + ')', width: layout.width, height: layout.height }}>
            <svg width={layout.width} height={layout.height} aria-hidden="true" fill="none">
              {layout.lines.map(({ d, secondary }, i) => <g key={i} strokeDasharray={secondary ? '6 5' : undefined}>
                <path d={d} stroke="#33230c" strokeWidth="7" />
                <path d={d} stroke={secondary ? '#f3e5cd' : '#ffda93'} strokeWidth="3.5" />
              </g>)}
            </svg>
            {[...layout.positions].map(([group, pos]) => <div key={group.id} className="oak-unit" data-level={group.level} style={{ left: pos.x, top: pos.y }}>
              {group.members.map(p => <Person key={p.memorial_id} person={p} active={p === person}
                label={p === person ? null : labels[p.memorial_id] || t('Связь не уточнена', 'Unspecified link')}
                onClick={() => pickCard(p)} />)}
              {group.members.map((p, index) => <React.Fragment key={'more-'+p.memorial_id}>
                {more(p, ((index + .5) * 100 / group.members.length) + '%')}
              </React.Fragment>)}
              {group.members.length === 2 && <Heart/>}
              {group.children.size > 0 && <button type="button" className="oak-fold" aria-expanded={!folded.has(group.id)}
                aria-label={(folded.has(group.id) ? t('Раскрыть ветвь', 'Expand branch') : t('Свернуть ветвь', 'Collapse branch')) + ' · ' + group.members[0].name}
                onClick={() => toggle(group)}>{folded.has(group.id) ? '+ ' + (pos.hidden || '') : '−'}</button>}
            </div>)}
            {layout.unions.map(({x,y,former},i) => <Heart key={'union'+i} former={former} style={{left:x,top:y}}/>)}
          </div>
        </div>
      </div>
      <span className="oak-count" role="status">{t('На дереве', 'Showing')} {layout.count} {t('из', 'of')} {graph.nodes.length}</span>
      <div className="oak-zoom">
        <button type="button" aria-label={t('Уменьшить','Zoom out')} onClick={() => magnify(.8)}>−</button>
        <span>{Math.round(scale * 100)}%</span>
        <button type="button" onClick={() => setZoom(fit)}>{t('Всё дерево', 'Fit tree')}</button>
        <button type="button" aria-label={t('Увеличить','Zoom in')} onClick={() => magnify(1.25)}>+</button>
      </div>
    </div>}
    <div className="oak-footer">
      {!list && person.is_card && <button type="button" onClick={()=>show(person)}>{t('Открыть карточку','Open card')} · {person.name}</button>}
      {onClassic && <button type="button" onClick={onClassic}>{t('Ручная расстановка', 'Manual layout')}</button>}
      {!list && onAdd && <button type="button" className="oak-primary" onClick={onAdd}>{t('Добавить родственника', 'Add a relative')} · {memorialName(person)}</button>}
    </div>
    <dialog ref={dialog} aria-label={memorialName(person)} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close() }}>
      {profile}
    </dialog>
  </section>
}
