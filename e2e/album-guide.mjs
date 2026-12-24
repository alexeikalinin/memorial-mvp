// Test the built site with a new synthetic account and no external traffic.
import {chromium, webkit, expect} from '@playwright/test'
import {fileURLToPath} from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
for (const [engine,width,height] of [[chromium,1200,800],[webkit,390,844],[chromium,320,568],[webkit,740,360]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({viewport:{width,height}, reducedMotion:'reduce'})
    page.setDefaultTimeout(15000)
    await page.addInitScript(()=>localStorage.setItem('authToken','synthetic-only'))
    const created = []
    await page.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url()), path=url.pathname
      if (req.isNavigationRequest()) return route.fulfill({path:fileURLToPath(new URL('index.html',app))})
      if (url.hostname==='guide.test' && path.startsWith('/app/assets/'))
        return route.fulfill({path:fileURLToPath(new URL(path.slice(5),app))})
      if (path.endsWith('/api/v1/memorials/') && req.method()==='POST') {
        created.push(req.postDataJSON())
        return route.fulfill({status:201,json:{id:901,...created[0]}})
      }
      if (!path.includes('/api/') || req.method()!=='GET') return route.abort()
      if (path.endsWith('/memorials/901')) return route.fulfill({json:{id:901,...created[0],current_user_role:'owner',media:[],memories:[]}})
      return route.fulfill({json:path.endsWith('/auth/me')?{id:777,email:'guide@example.test',email_verified:true,plan:'free'}:[]})
    })
    const card = page.getByRole('dialog')
    await page.goto('https://guide.test/app/')
    await card.waitFor()
    await expect(card.getByRole('heading')).toContainText('Пока мы помним')
    await page.keyboard.press('ArrowRight')
    await expect(card.getByRole('heading')).toContainText('Создайте')
    await page.locator('.tutorial-prev').click()
    await page.keyboard.press('Escape')
    await expect(card).toHaveCount(0)
    await page.getByText('Профиль',{exact:true}).click()
    await page.getByRole('button',{name:'Семейное кино'}).click()
    await card.getByRole('button',{name:'Закрыть'}).click()
    await expect(card).toHaveCount(0)
    const welcome='https://guide.test/app/memorials/new?welcome=1'
    await page.goto(welcome)
    for (let i=0;i<8;i++) {
      await expect(card).toContainText(i?'Шаг '+i+' из 7':'Вспоминай')
      await expect(card).not.toContainText(/ИИ|цифровым образом/)
      await expect(card.locator('.cinema-scene img')).toHaveJSProperty('complete',true)
      expect(await card.locator('.cinema-scene img').evaluate(e=>e.naturalWidth)).toBeGreaterThan(0)
      expect(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1)).toBeTruthy()
      if (process.env.GUIDE_SCREENSHOTS) await page.screenshot({path:process.env.GUIDE_SCREENSHOTS+'/'+width+'-'+i+'.png'})
      await page.locator('.tutorial-next').click()
    }
    await expect(card).toHaveCount(0)
    await expect(page).toHaveURL(/memorials\/new$/)
    await page.goto(welcome)
    await page.locator('.tutorial-skip').click()
    await expect(card).toHaveCount(0)
    await page.locator('#name').fill('Test Page')
    await page.locator('details.create-optional summary').click()
    const birth = page.locator('#birth_date')
    const submit = page.locator('.memorial-form button[type=submit]')
    await birth.pressSequentially('29021901')
    await expect(birth).toHaveValue('29.02.1901')
    await submit.click()
    await expect(page.locator('.memorial-form [role=alert]')).toBeVisible()
    expect(created).toHaveLength(0)
    await birth.fill('')
    await birth.pressSequentially('29022000')
    await expect(birth).toHaveValue('29.02.2000')
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width+1)
    await submit.click()
    await expect(page).toHaveURL(/memorials\/901$/)
    expect(created).toEqual([expect.objectContaining({name:'Test Page',birth_date:'2000-02-29T00:00:00Z',is_public:false,gender:null})])
    console.log(engine.name(),width,'PASS')
  } finally {await browser.close()}
}
