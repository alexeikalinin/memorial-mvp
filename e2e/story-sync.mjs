// Only run against a disposable local API with no provider credentials and the built app.
import {chromium, webkit} from '@playwright/test'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:4189/app/'
const api = 'http://127.0.0.1:8189'
const name = 'story' + Date.now()
const credentials = {email:name+'@example.com', password:'temporary-qa-password'}
async function post(path, body, token) {
  const response = await fetch(api+'/api/v1/'+path,{method:'POST',headers:{'Content-Type':'application/json',
    ...(token ? {Authorization:'Bearer '+token} : {})},body:JSON.stringify(body)})
  assert.ok(response.ok,path+' '+response.status)
  return response.json()
}
await post('auth/register',{...credentials,username:name,full_name:'Тест'})
const {access_token:token} = await post('auth/login',credentials)
const {id} = await post('memorials/',{name:'Тестовая страница',gender:'female'},token)
const browsers = []
async function open(engine,width) {
  const browser = await engine.launch()
  browsers.push(browser)
  const p = await browser.newPage({viewport:{width,height:844},isMobile:width<600,hasTouch:width<600})
  p.setDefaultTimeout(12000)
  await p.addInitScript(t=>localStorage.setItem('authToken',t),token)
  await p.route('**/*',async r=>{
    const url = new URL(r.request().url())
    if (url.origin!==new URL(base).origin) return r.abort()
    if (r.request().isNavigationRequest()) return r.fulfill({response:await r.fetch({url:base})})
    if(url.pathname.startsWith('/api/')) return r.fulfill({response:await r.fetch({url:api+url.pathname+url.search})})
    return r.continue()
  })
  await p.goto(base+'memorials/'+id)
  await p.locator('[data-tour=tab-memories]').click()
  await p.locator('[data-tour=memories-add]').click()
  await p.locator('#content:enabled').waitFor()
  return p
}
const saved = p=>p.locator('.draft-info').filter({hasText:'Черновик сохранён'}).waitFor()
const fit = async p=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1))
const wav = Buffer.alloc(16044)
wav.write('RIFF'); wav.writeUInt32LE(wav.length-8,4); wav.write('WAVEfmt ',8)
wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22)
wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28); wav.writeUInt16LE(2,32)
wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(16000,40)
try {
  const desktop=await open(chromium,1280)
  await desktop.locator('#content').fill('Летом мы ходили в лес.')
  await desktop.locator('.story-upload input').setInputFiles({name:'one.wav',mimeType:'audio/wav',buffer:wav})
  await saved(desktop); await fit(desktop)
  const phone=await open(webkit,390)
  assert.equal(await phone.locator('#content').inputValue(),'Летом мы ходили в лес.')
  await phone.locator('.story-recorder audio').waitFor()
  await phone.locator('#content').fill('Летом мы ходили в лес за грибами.')
  await saved(phone); await fit(phone)
  await desktop.locator('#content').fill('Другая версия')
  await desktop.getByText('Открыть сохранённую версию').click()
  await desktop.locator('#content:enabled').waitFor()
  assert.equal(await desktop.locator('#content').inputValue(),'Летом мы ходили в лес за грибами.')
  await phone.locator('.memory-form button[type=submit]').click()
  await phone.getByText('Послушать голос',{exact:true}).click()
  const audio=phone.locator('.story-original audio')
  await audio.waitFor()
  assert.deepEqual(Buffer.from(await audio.evaluate(async a=>Array.from(new Uint8Array(await (await fetch(a.src)).arrayBuffer())))),wav)
  await fit(phone)
  console.log('PASS Chromium desktop → WebKit phone, conflict, publish and identical WAV')
} finally { await Promise.all(browsers.map(b=>b.close())) }
