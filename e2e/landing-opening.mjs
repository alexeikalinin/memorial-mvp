// Run against the built public landing, never the Vite SPA dev server.
import assert from 'node:assert/strict'
import { chromium, webkit, devices } from 'playwright'

const base = process.argv[2] || 'http://127.0.0.1:48723/'
for (const [engine, profile, label] of [
  [chromium, {viewport:{width:1440,height:900}}, 'desktop'],
  [webkit, devices['iPhone 13'], 'iphone'],
  [chromium, devices['Pixel 7'], 'android']
]) {
  const browser = await engine.launch()
  try {
    const context = await browser.newContext({...profile, reducedMotion:'no-preference'})
    let loads = 0
    context.on('request', request => {
      if (request.url().endsWith('/memory-opening.js')) loads++
    })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const opened = async tab => {
      await tab.waitForFunction(() => !document.documentElement.classList.contains('memory-opening'))
      assert.equal(await tab.locator('#memory-opening').count(), 0)
      assert.equal(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      assert.equal(await tab.locator('.nav-logo .brand-motion').evaluate(img=>getComputedStyle(img).opacity),'1')
    }
    const visit = tab => tab.goto(base,{waitUntil:'commit'})
    await visit(page)
    await page.waitForSelector('#memory-opening',{timeout:5500})
    // Inspect the canvas directly, independently of external landing fonts.
    await page.waitForFunction(() => {
      const film = document.getElementById('memory-opening')
      if (film instanceof HTMLImageElement) return film.naturalWidth === 384 && film.getAnimations().some(a=>a.currentTime>300)
      const sheet = film?.querySelector('img')
      if (sheet) return sheet.naturalWidth === 3072 && sheet.getAnimations().some(a=>a.currentTime>400)
      if (!film?.width) return false
      const data = film.getContext('2d').getImageData(
        Math.floor(film.width * .3), Math.floor(film.height * .32),
        Math.floor(film.width * .4), Math.floor(film.height * .25)
      ).data
      let bright = 0
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 175 && data[i+3] > 150 && ++bright > 140) return true
      }
      return false
    }, null, {timeout:5000})
    const variant = await page.locator('#memory-opening').evaluate(el=>el.tagName)
    console.log(label, 'opening', variant)
    await opened(page)
    await page.reload({waitUntil:'domcontentloaded'})
    await opened(page)
    const other = await context.newPage()
    await other.goto(base,{waitUntil:'domcontentloaded'})
    await opened(other)
    assert.equal(loads,1)
    assert.deepEqual(errors,[])
    await context.close()
    const next = await browser.newPage({...profile,reducedMotion:'no-preference'})
    await visit(next)
    await next.waitForSelector('#memory-opening',{timeout:5500})
    await next.keyboard.press('Escape')
    await opened(next)
    const reduced = await browser.newPage({...profile,reducedMotion:'reduce'})
    await reduced.goto(base,{waitUntil:'domcontentloaded'})
    assert.equal(await reduced.locator('.memory-opening, #memory-opening').count(),0)
    assert.equal(await reduced.locator('.nav-logo .brand-still').isVisible(),true)
    console.log(label,'first visit, reload, second tab, new session, skip and reduced motion OK')
  } finally {await browser.close()}
}
