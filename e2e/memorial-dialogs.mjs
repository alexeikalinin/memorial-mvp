// Run against a local build. Network requests outside this fixture are blocked.
import {chromium, webkit} from '@playwright/test'
import assert from 'node:assert/strict'
const base = process.env.TEST_SITE || 'http://127.0.0.1:18423/app/'
assert.equal(new URL(base).hostname,'127.0.0.1')
const items = Array.from({length:50},(_,i)=>({
 id:i+1, kind:i%2?'candle':'flowers', variant:i%2?'classic':'roses',
 flower_type:i%2?null:'roses',flower_color:'red',display_name:'Гость '+(i+1),
 comment:i===2?'А'.repeat(500):'Светлая память.', created_at:new Date().toISOString(),
 expires_at:new Date(Date.now()+8000000).toISOString()
}))
for (const [engine,width,height] of [[chromium,1280,720],[chromium,550,480],[webkit,390,844],[chromium,320,568]]) {
 const browser=await engine.launch()
 const p=await browser.newPage({viewport:{width,height}})
 p.setDefaultTimeout(7500)
 const errors=[]
 p.on('pageerror',err=>errors.push(err.message))
 try {
  await p.addInitScript(()=>localStorage.setItem('authToken','qa-only'))
  await p.route('**/*',async r=>{
    const url=new URL(r.request().url()),path=url.pathname
    if(url.origin!==new URL(base).origin)return r.abort()
    if(r.request().isNavigationRequest())return r.fulfill({response:await r.fetch({url:base})})
    if(!path.startsWith('/api/'))return r.continue()
    const json=path.endsWith('/auth/me')?{id:1,is_service_owner:true,email:'qa@example.test',email_verified:true,plan:'plus'}:
     path.endsWith('/memorials/1')?{id:1,name:'Анна Иванова',owner_id:1,current_user_role:'owner',is_public:false}:
     path.includes('/signs')?{items,total:50,candle_lit:true}:
     path.endsWith('/access')?[{user_id:2,user_email:'test'.repeat(14)+'@example.test',role:'editor'}]:
     path.endsWith('/access/requests')?[{id:4,user_email:'guest@example.test',requested_role:'viewer',message:'В'.repeat(180)}]:[]
    return r.fulfill({json})
  })
  await p.goto(base+'memorials/1')
  const dialog=p.locator('dialog.memorial-dialog[open]')
  const inspect=async type=>{
    await dialog.waitFor()
    const metrics=await dialog.evaluate(d=>{
      const b=d.getBoundingClientRect(),scroll=d.querySelector('.memorial-dialog-scroll')
      const clipped=[...d.querySelectorAll('input,select,button')].filter(e=>{
       const r=e.getBoundingClientRect()
       return r.right>b.right+1||r.left<b.left-1
      })
      return [Math.abs(b.x+b.width/2-document.documentElement.clientWidth/2),Math.abs(b.y+b.height/2-innerHeight/2),scroll.scrollWidth-scroll.clientWidth,clipped.length]
    })
    assert.ok(metrics[0]<=3 && metrics.slice(1).every(n=>n<1.1),JSON.stringify({type,width,metrics}))
    if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+type+width+'.png'})
    const scroll=dialog.locator('.memorial-dialog-scroll')
    await scroll.evaluate(el=>el.scrollTop=el.scrollHeight)
    await p.waitForTimeout(170)
    assert.ok(await scroll.evaluate(el=>el.scrollTop+el.clientHeight>=el.scrollHeight-2))
    if(type==='access')await p.keyboard.press('Escape')
    else await dialog.getByRole('button',{name:'Закрыть'}).click()
    await dialog.waitFor({state:'hidden'})
  }
  await p.locator('.visitor-list-button').click()
  assert.equal(await dialog.locator('li').count(),50)
  await inspect('active')
  for(const [name,type] of [['Знаки памяти','journal'],['Доступ','access']]){
   await p.locator('summary').filter({hasText:'Ещё разделы'}).click()
   await p.locator('.memory-tools button').filter({hasText:name}).first().click()
   if(type==='journal')await dialog.getByText('Гость 50',{exact:true}).waitFor()
   else await dialog.locator('.invite-item').first().waitFor()
   await inspect(type)
  }
  assert.deepEqual(errors,[])
  console.log(engine.name(),width,'PASS')
 } catch(e){console.log(errors,(await p.locator('body').innerText()).slice(0,320)); throw e}
 finally{await browser.close()}
}
