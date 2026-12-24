import {useState} from 'react'
import api from '../api/client'

export default function DeleteAccount({user,en,onClose,onDeleted}){
  const [email,setEmail]=useState('')
  const [confirmation,setConfirmation]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const valid=email.trim().toLowerCase()===user.email.toLowerCase()&&confirmation.trim()==='УДАЛИТЬ'
  async function submit(e){
    e.preventDefault()
    if(!valid||busy)return
    setBusy(true)
    try{
      const {data}=await api.post('/auth/me/delete',{confirmation,email},{timeout:0})
      for(const id of data.memorial_ids) localStorage.removeItem('chat_'+id)
      for(const key of Object.keys(localStorage)){
        if(/^chat_v2_\d+_/.test(key)&&key.split('_')[3]===String(user.id))localStorage.removeItem(key)
      }
      onDeleted()
    }catch{
      setError(en?'Could not confirm deletion. Check your account.':'Не удалось подтвердить удаление. Проверьте состояние аккаунта.')
      setBusy(false)
    }
  }
  return <dialog ref={node=>{if(node&&!node.open)node.showModal()}} className="memorial-share"
    aria-labelledby="delete-heading" onCancel={e=>busy?e.preventDefault():onClose()}>
    <form className="kin" onSubmit={submit}>
      <section>
        <h2 id="delete-heading">{en?'Delete account':'Удалить аккаунт'}</h2>
        <p>{en?'Your account, memorials you own and their files will be permanently removed, including shared pages. Transfer ownership first to keep a memorial. File removal may take time.':'Аккаунт, все ваши мемориалы и их файлы будут удалены без возможности восстановления. Родные потеряют доступ к этим страницам. Чтобы сохранить мемориал, сначала передайте владение. Очистка файлов может занять время.'}</p>
        <label>{user.email}<input placeholder={en?'Enter your email':'Введите вашу почту'} autoComplete="off" required type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
        <label>{en?'Type УДАЛИТЬ':'Введите слово УДАЛИТЬ'}<input required autoComplete="off" value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
        {error&&<p role="alert">{error}</p>}
        <button disabled={busy} type="button" onClick={onClose}>{en?'Cancel':'Отмена'}</button>
        <button type="submit" disabled={busy||!valid} style={{color:'#ffb6aa'}}>{en?'Permanently delete':'Удалить навсегда'}</button>
      </section>
    </form>
  </dialog>
}
