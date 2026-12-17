// Serve frontend/dist on 127.0.0.1:4189. No application data is read or written.
import { chromium, webkit } from '@playwright/test'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:4189/app/'
for (const [engine, width] of [[chromium,1280],[chromium,360],[webkit,390]]) {
  const browser = await engine.launch(engine===chromium ? {args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']} : {})
  const p = await browser.newPage({viewport:{width,height:844},hasTouch:width<600,isMobile:width<600})
  const errors = [], writes = []
  p.setDefaultTimeout(5000)
  p.on('pageerror', e => errors.push(e.message))
  let person = {id:1,name:'Анна Иванова',owner_id:1,current_user_role:'owner',is_public:false}
  let attempts = 0
  try {
    await p.addInitScript(()=>localStorage.setItem('authToken','qa-only'))
    await p.route('**/*',async r=>{
      const req=r.request(), url=new URL(req.url()), path=url.pathname
      if(url.origin!==new URL(base).origin) return r.abort()
      if(req.isNavigationRequest()) return r.fulfill({response:await r.fetch({url:base})})
      if(!path.startsWith('/api/')) return r.continue()
      if(path.endsWith('/draft')) return r.fulfill({json:req.method()==='PUT'?{revision:'test-revision'}:null})
      if(path.endsWith('/transcribe')) {
        attempts++
        return attempts===1 ? r.fulfill({status:503,json:{detail:'Unavailable'}}) : r.fulfill({json:{text:'Мы вместе ходили за грибами.'}})
      }
      if(req.method()!=='GET') {
        const data=req.postDataJSON()
        writes.push({path,data})
        if(req.method()==='PATCH') person={...person,...data}
        if(path.endsWith('/memorials/')) return r.fulfill({json:{...data,id:writes.length===1?1:2}})
      }
      const json=path.endsWith('/auth/me')?{id:1,email:'qa@example.test',email_verified:true,plan:'plus'}:
        path.endsWith('/family/search') && url.searchParams.get('q')==='Пётр' ? [{id:3,name:'Пётр Иванов',gender:'male'}]:
        path.endsWith('/memorials/3') ? {id:3,name:'Пётр Иванов',gender:'male'}:
        path.endsWith('/memorials/1')?person:path.endsWith('/full-tree')?{root_id:1,nodes:[],edges:[]}:
        path.endsWith('/avatar/chat')?{answer:'Меня зовут Анна Иванова.',sources:[]}:
        path.includes('/signs')?{items:[]}:[]
      return r.fulfill({json})
    })
    const button = name=>p.getByRole('button',{name,exact:true})
    const tab = key=>p.locator('[data-tour=tab-'+key+']').click()
    const fit = async section=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),section+' overflow')
    await p.goto(base+'memorials/new')
    await p.locator('#name').fill('Анна Иванова')
    await p.locator('input[value=female]').check()
    await fit('create')
    await p.locator('.create-optional summary').click()
    await p.locator('#birth_date').fill('01011960')
    await p.locator('#death_date').fill('01011940')
    await p.locator('.memorial-form button[type=submit]').click()
    await p.locator('.memorial-form [role=alert]').waitFor()
    assert.equal(writes.length,0)
    await p.locator('#death_date').fill('')
    await p.locator('.create-optional summary').click()
    await p.locator('.memorial-form button[type=submit]').click()
    await p.locator('.memorial-shortcuts').waitFor()
    assert.equal(writes[0].data.is_public,false)
    assert.equal(writes[0].data.gender,'female')
    await tab('add')
    await p.locator('#content').fill('Летом.')
    if(engine===chromium){
      await button('Начать запись').click()
      await p.locator('.recording-stop').waitFor()
      await p.waitForTimeout(800)
      await p.locator('.recording-stop').click()
    } else await p.locator('.story-upload input').setInputFiles({name:'sample.m4a',mimeType:'audio/mp4',buffer:Buffer.from('test')})
    await button('Перевести в текст').click()
    await p.locator('.story-recorder [role=alert]').waitFor()
    await button('Перевести в текст').click()
    await p.locator('.story-recorder [role=status]').waitFor()
    assert.equal(await p.locator('#content').inputValue(),'Летом.\n\nМы вместе ходили за грибами.')
    await fit('voice')
    await p.locator('.memory-form button[type=submit]').click()
    await button('Спросить ИИ о воспоминаниях').click()
    await button('Как тебя зовут?').click()
    assert.equal(await p.locator('.chat-input').inputValue(),'Как тебя зовут?')
    assert.ok(!writes.some(w=>w.path.endsWith('/chat')))
    await p.locator('.send-btn').click()
    await p.getByText('Меня зовут Анна Иванова.',{exact:true}).waitFor()
    await fit('chat')
    const more=()=>p.locator('.memorial-shortcuts summary').click()
    await more()
    await button('Оформление').click()
    await p.locator('.decor-grid button').first().click()
    await p.locator('.decor-panel summary').click()
    await p.locator('.appearance-selection-tabs button').nth(3).click()
    await fit('decor')
    await p.locator('.decor-panel summary').click()
    await button('Сохранить оформление').click()
    await p.locator('.decor-panel').waitFor({state:'hidden'})
    assert.equal(person.appearance_settings.flower_type,'lilies')
    await more()
    await button('Оформление').click()
    await button('Показать предыдущий вариант').click()
    await button('Сохранить оформление').click()
    await p.locator('.decor-panel').waitFor({state:'hidden'})
    assert.equal(person.appearance_settings.flower_type,'carnations')
    await more()
    await tab('family')
    await p.locator('.ft-start button').click()
    await button('Мать').click()
    await button('Создать новую').click()
    await p.locator('#ft-person-name').fill('Мария Иванова')
    await fit('tree')
    await button('Подтвердить связь').click()
    await p.locator('.ft-link-form').waitFor({state:'hidden'})
    const link=writes.find(w=>w.path.endsWith('/relationships')).data
    assert.deepEqual([link.relationship_type,link.related_memorial_id,link.is_public],['parent',2,false])
    await p.locator('.ft-start button').click()
    await button('Отец').click()
    await p.locator('#ft-memorial-search').fill('Пётр')
    await p.locator('.ft-search-result button').first().click()
    await button('Подтвердить связь').click()
    await p.locator('.ft-link-form').waitFor({state:'hidden'})
    assert.equal(writes.filter(w=>w.path.endsWith('/memorials/')).length,2)
    assert.equal(writes.filter(w=>w.path.endsWith('/relationships')).at(-1).data.related_memorial_id,3)
    assert.deepEqual(errors,[])
    console.log(engine.name(),width,'PASS')
  } catch(e) {
    console.error(engine.name(),width,e.message.slice(0,320),errors,(await p.locator('body').innerText()).slice(-400))
    process.exitCode=1
  } finally {await browser.close()}
}
