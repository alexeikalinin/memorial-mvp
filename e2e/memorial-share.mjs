// Run after a local frontend build. No messages or API writes leave the browser.
import { chromium, webkit } from '@playwright/test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
for (const [engine, width] of [[chromium, 1280], [webkit, 390]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 500, hasTouch: width < 500 })
    page.setDefaultTimeout(15000)
    let qr = 0
    const writes = []
    await page.route('**/*', route => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (req.method() !== 'GET') {
        writes.push(path)
        return route.abort()
      }
      if (req.isNavigationRequest()) return route.fulfill({ path: fileURLToPath(new URL('index.html', app)) })
      if (/^\/app\/assets\/[\w.-]+$/.test(path)) {
        return route.fulfill({ path: fileURLToPath(new URL(path.slice(5), app)) })
      }
      if (!path.includes('/api/')) return route.abort()
      if (path.endsWith('/kin/1/share')) {
        qr++
        return qr===1?route.fulfill({ status: 503, json: {} }):route.fulfill({json:{link:'http://archive.test/app/m/1',qr:'data:image/png;base64,AA=='}})
      }
      const json = path.endsWith('/memorials/1') ? { id: 1, name: 'Тест', is_public: true }
        : path.includes('/signs') ? { items: [] } : []
      return route.fulfill({ json })
    })
    await page.goto('http://archive.test/app/m/1')
    await page.locator('[data-tour=tab-share]').click()
    const dialog = page.locator('dialog[open].memorial-share')
    await dialog.locator('[role=alert]').waitFor()
    assert.equal(qr, 1)
    assert.equal(await dialog.locator('.share-url').count(), 0)
    assert.match(await dialog.locator('.hub-pill').innerText(), /ID 1/)
    await dialog.getByRole('button',{name:'Повторить'}).click()
    await dialog.locator('.share-url').waitFor()
    assert.equal(qr, 2)
    assert.equal(await dialog.locator('.share-url').getAttribute('href'), 'http://archive.test/app/m/1')
    await dialog.locator('.share-close').click()
    await page.locator('[data-tour=tab-memories]').click()
    await page.locator('.btn-share-memory').click()
    await page.locator('.public-submit-memory textarea').waitFor()
    assert.equal(await page.locator('[data-tour=tab-memories]').getAttribute('aria-pressed'), 'true')
    assert.deepEqual(writes, [])
    console.log(engine.name(), width, 'guest contribution and QR fallback passed')
  } finally { await browser.close() }
}
