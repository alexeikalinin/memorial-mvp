// Test the built site with a new synthetic account and no external traffic.
import {chromium, webkit, expect} from '@playwright/test'
import {fileURLToPath} from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
for (const [engine,width,height] of [[chromium,1200,800],[webkit,390,844],[chromium,320,568],[webkit,740,360]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({viewport:{width,height}, reducedMotion:'reduce'})
    page.setDefaultTimeout(6000)
    await page.addInitScript(()=>localStorage.setItem('authToken','synthetic-only'))
    await page.route('**/*',route=>{
      const req=route.request(), url=new URL(req.url()), path=url.pathname
      if (req.isNavigationRequest()) return route.fulfill({path:fileURLToPath(new URL('index.html',app))})
      if (url.hostname==='guide.test' && path.startsWith('/app/assets/'))
        return route.fulfill({path:fileURLToPath(new URL(path.slice(5),app))})
      if (!path.includes('/api/') || req.method()!=='GET') return route.abort()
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
    console.log(engine.name(),width,'PASS')
  } finally {await browser.close()}
}
