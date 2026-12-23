import { useState } from 'react'
import './FirstSteps.css'

export default function FirstSteps({lang, go, invite, close, tour, portrait}) {
  const t = (ru,en) => lang === 'en' ? en : ru
  const steps = [
    [t('Выбрать портрет','Choose portrait'), t('Выберите снимок, на котором легко узнать близкого человека.','Pick a photo that reminds you of them.'),portrait],
    [t('Добавить историю','Add a story'),t('Вспомните один день вместе. Хватит и пары предложений.','A day together, in a sentence or two.'),()=>go('add')],
    [t('Записать голос','Record a story'),t('Расскажите историю вслух с помощью микрофона в форме воспоминания.','Use the microphone in the story form to record a memory.'),()=>go('add')],
    [t('Добавить родных','Add relatives'),t('Начните с бесплатных личных карточек в дереве.','Start with free private cards in the tree.'),()=>go('family')],
    [t('Пригласить близких','Invite family'),t('Создайте ссылку для тех, кому хотите доверить семейные истории.','Create an invitation link for the people you trust.'),invite],
    [t('Задать вопрос','Ask a question'),t('Спросите о том, что уже есть в воспоминаниях.','Ask about a story you saved.'),()=>go('chat')],
  ]
  const [index,setIndex] = useState(0)
  const [title,hint,action]=steps[index]
  return <section className="first-steps">
    <div><small>{t('Первые шаги','First steps')} · {index+1} / {steps.length}</small>
      <h3>{title}</h3><p>{hint}</p></div>
    <div className="step-buttons">
      <button className="step-primary" onClick={()=>{action();if(index<steps.length-1)setIndex(index+1)}}>{title}</button>
      {index>0 && <button onClick={()=>setIndex(index-1)}>{t('Назад','Back')}</button>}
      {index<steps.length-1 && <button onClick={()=>setIndex(index+1)}>{t('Пропустить','Skip')}</button>}
      <button onClick={close}>{t('Завершить','Finish')}</button>
      <button onClick={tour}>{t('Обзор','Take a tour')}</button>
    </div>
  </section>
}
