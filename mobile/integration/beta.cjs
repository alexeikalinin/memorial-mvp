// Run only against readiness_server and localhost Metro. Never use a real mic.
const {chromium,expect}=require('../../e2e/node_modules/@playwright/test');
(async()=>{
 const browser=await chromium.launch({args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const button=(p,name)=>p.getByRole('button',{name,exact:true});
 const transcript='Мы собрались всей семьёй.';
 let attempts=0;
 async function open(width,negative){
   const p=await browser.newPage({viewport:{width,height:844}});
   await p.route('**/api/v1/ai/transcribe',async route=>{
     attempts++;
     const body=route.request().postDataBuffer();
     expect(body?.includes('name="audio_file"')).toBe(true);
     expect(body.length).toBeGreaterThan(500);
     await route.fulfill({json:{text:transcript}});
   });
   p.setDefaultTimeout(30000);
   await p.goto('http://localhost:8081',{timeout:120000});
   await p.getByLabel('Электронная почта').fill('mobile-qa@example.com');
   const pass=p.getByLabel('Пароль',{exact:true});
   if(negative){
     await pass.fill('wrong-password');
     const bad=p.waitForResponse(r=>r.url().endsWith('/auth/login')&&r.request().method()==='POST');
     await pass.press('Enter');
     expect((await bad).status()).toBe(401);
   }
   await pass.fill('MobileTest123!');
   await button(p,'Войти').click();
   await p.getByRole('button').filter({hasText:'Соколова Александра'}).click();
   await button(p,'Воспоминания').click();
   await button(p,'+ Добавить воспоминание').click();
   return p;
 }
 try{
   const a=await open(390,true);
   const field=a.getByLabel('Ваше воспоминание',{exact:true});
   await field.fill('В тот день.');
   await button(a,'Записать голосом').click();
   await expect(a.getByRole('button',{name:/Остановить ·/})).toHaveCount(0);
   await expect(a.getByText(/в OpenAI/)).toBeVisible();
   await button(a,'Начать запись').click();
   const stop=a.getByRole('button',{name:/Остановить ·/});
   await stop.waitFor();
   await a.waitForTimeout(2800);
   expect(attempts).toBe(0);
   const uploaded=a.waitForResponse(r=>r.url().endsWith('/draft')&&r.request().method()==='PUT');
   await stop.click();
   const response=await uploaded;
   expect(response.ok()).toBe(true);
   const draft=await response.json();
   expect(draft.file_name).toMatch(/^voice\./);
   await expect(field).toHaveValue('В тот день.\n\n'+transcript);
   expect(attempts).toBe(1);
   await expect(button(a,'Перевести в текст')).toHaveCount(0);
   await field.fill('История из записи');
   await button(a,'Продолжить позже').click();
   await expect(a.getByLabel('Ваше воспоминание',{exact:true})).toHaveCount(0);
   const b=await open(1024,false);
   await expect(b.getByLabel('Ваше воспоминание',{exact:true})).toHaveValue('История из записи');
   await expect(button(b,'Перевести в текст')).toHaveCount(0);
   await button(b,'▶ Прослушать').first().click();
   await expect(button(b,'Пауза').first()).toBeVisible();
   const published=b.waitForResponse(r=>r.url().endsWith('/memories')&&r.request().method()==='POST');
   await button(b,'Сохранить').click();
   expect((await (await published).json()).has_original).toBe(true);
   await expect(b.getByLabel('Ваше воспоминание',{exact:true})).toHaveCount(0);
   expect(attempts).toBe(1);
   console.log('PASS wrong password, capture, automatic transcription once, edit, second session playback and publish with original');
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
