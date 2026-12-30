// Run with preview_server.py and Expo Web. Only synthetic accounts and local APIs.
const {chromium,expect}=require('../../e2e/node_modules/@playwright/test')
const D=process.env.SHOTS
;(async()=>{
 const b=await chromium.launch()
 const p=await b.newPage({viewport:{width:390,height:844},hasTouch:true})
 p.setDefaultTimeout(18000)
 const btn=name=>p.getByRole('button',{name,exact:true}).last()
 const ss=async name=>{if(!D)return;await p.waitForTimeout(600);await p.screenshot({path:D+'/'+name+'.png'})}
 p.on('pageerror',e=>console.log(e.message.slice(0,200)))
 await p.route('**/api/**',r=>['localhost','127.0.0.1'].includes(new URL(r.request().url()).hostname)?r.continue():r.abort())
 try{
 await p.goto('http://127.0.0.1:8081/',{timeout:80000})
 await p.getByLabel('Электронная почта').fill('mobile-qa@example.com')
 await p.getByLabel('Пароль',{exact:true}).fill(process.env.QA_PASSWORD || 'MobileTest123!')
 await btn('Войти').click()
 await p.getByRole('button').filter({hasText:'Анна Соколова'}).first().click()
 await btn('Управление страницей').click()
 await p.getByRole('button',{name:/^Сведения и оформление/}).click()
 const c=await p.context().newCDPSession(p)
 async function swipe(x,y,dx,dy){
 for(let i=0;i<=10;i++){
 await c.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{x:x+dx*i/10,y:y+dy*i/10}]})
 await p.waitForTimeout(22)}
 await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
 await p.waitForTimeout(320)}
 for(const [width,height] of [[390,844],[320,568],[430,932],[844,390],[768,1024]]){
 await p.setViewportSize({width,height})
 await btn('Выбрать оформление').click()
 const next=btn('Следующее оформление')
 await next.waitFor()
 await p.waitForTimeout(400)
 const pos=await next.boundingBox()
 const x=width/2,y=pos.y+24
 await swipe(x,y,-94,3)
 await expect(p.getByText(/· 1 из 12/)).toBeVisible({timeout:10000})
 await ss('new'+width)
 await swipe(x,y,95,0)
 await expect(p.getByText(/· 12 из 12/)).toBeVisible({timeout:10000})
 await swipe(x,y,6,-85)
 await expect(p.getByText(/· 12 из 12/)).toBeVisible()
 await expect(btn('Отмена')).toBeInViewport()
 await btn('Отмена').click()
 await expect(next).toHaveCount(0)
 console.log('PASS',width,height)
 }
 }catch(e){await ss('err2');console.error(e.message.slice(0,420));process.exitCode=1}finally{await b.close()}
})()
