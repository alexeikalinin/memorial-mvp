import { relationshipChoices, choiceValue } from '../utils/relationshipChoices'
import { useLanguage } from '../contexts/LanguageContext'

export default function RelationshipTypeSelect({ id, type, gender, onChange, disabled = false }) {
  const { lang } = useLanguage()
  const options = relationshipChoices(lang)
  const value = choiceValue(type, gender)
  const en = lang === 'en'
  return <>
    <div className="kin-shortcuts">
      {options.filter(o => ['parent', 'child', 'spouse', 'sibling'].includes(o.type)).map(o =>
        <button key={o.value} type="button" disabled={disabled} aria-pressed={value === o.value}
          onClick={() => onChange(o)}>{o.label}</button>
      )}
    </div>
    <label htmlFor={id}>{en ? 'All relationships' : 'Все варианты родства'}</label>
    <select id={id} value={value} disabled={disabled} required
      onChange={e => onChange(options.find(o => o.value === e.target.value))}>
      <option value="" disabled>{en ? 'Choose a relationship' : 'Выберите связь'}</option>
      {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
    <details className="kin-help">
      <summary>{en ? 'How to add cousins and half-siblings' : 'Как добавить двоюродных и неполнородных братьев и сестёр'}</summary>
      <p>{en ? 'For cousins, link each person to their parent and connect the parents as siblings. For half-siblings, choose the option with one shared parent.' : 'Для двоюродных свяжите каждого с его родителем, затем укажите, что родители — брат или сестра друг другу. Если общий родитель только один, выберите в списке вариант «с одним общим родителем».'}</p>
    </details>
  </>
}
