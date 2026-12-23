// Run after the frontend build. All requests stay inside Playwright.
import { chromium, webkit } from '@playwright/test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
const records = [
  { id: 1, name: 'Алёна Лесная', maiden_name: 'Весенняя', birth_date: '1959-01-01' },
  { id: 2, name: 'Пётр Александрович Воскресенский', memories_count: 7, cover_photo_id: 20 },
]
for (const [engine, width] of [[webkit, 320], [chromium, 390], [webkit, 768], [chromium, 1280]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 812 }, hasTouch: width < 500, isMobile: width < 500 })
    await page.addInitScript(() => {
      localStorage.setItem('authToken', 'synthetic-only')
      localStorage.setItem('demo_tutorial_v1', 'done')
    })
    let demoAttempts = 0
    let single = false
    await page.route(/^https?:/, route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (request.isNavigationRequest()) return route.fulfill({ path: fileURLToPath(new URL('index.html', app)) })
      if (/^\/app\/assets\/[\w.-]+$/.test(path)) {
        return route.fulfill({ path: fileURLToPath(new URL(path.slice(5), app)) })
      }
      if (!path.includes('/api/')) return route.abort()
      if (path.endsWith('/media/portrait/2/cover.jpg')) {
        return route.fulfill({ path: fileURLToPath(new URL('../frontend/landing/images/victor-sonya.jpg', import.meta.url)) })
      }
      if (path.endsWith('/auth/resend-verification')) return route.fulfill({ status: 503, json: {} })
      if (path.endsWith('/memorials/demo')) {
        if (!demoAttempts++) return route.fulfill({ status: 503, json: {} })
        return route.fulfill({ json: [{ id: 5, name: 'Oliver Kelly', birth_date: '1940-01-01' }] })
      }
      const json = path.endsWith('/auth/me') ? { id: 1, email: 'long-address-for-the-mobile-verification-banner@example.test', email_verified: false }
        : path.endsWith('/memorials/') ? (single ? records.slice(0, 1) : records) : []
      return route.fulfill({ json })
    })
    await page.goto('http://archive.test/app/')
    const cards = page.locator('.memorial-card')
    await cards.first().waitFor()
    assert.equal(await page.locator('.memorials-grid').getAttribute('data-view'), 'album')
    assert.equal(await page.getByRole('button', { name: 'Альбом', exact: true }).getAttribute('aria-pressed'), 'true')
    assert.equal(await page.locator('.memorials-grid').evaluate(el =>
      getComputedStyle(el).gridTemplateColumns.split(' ').length), width < 500 ? 2 : width === 768 ? 3 : 5)
    assert.ok(await cards.evaluateAll(items => items.every(card => {
      const portrait = card.querySelector('.directory-portrait').getBoundingClientRect()
      const name = card.querySelector('h3').getBoundingClientRect()
      return portrait.height > portrait.width && portrait.bottom <= name.top && name.bottom <= card.getBoundingClientRect().bottom
    })))
    await page.waitForFunction(() => document.querySelector('.directory-photo')?.naturalWidth > 0)
    assert.equal(await page.locator('.directory-initials').innerText(), 'АЛ')
    const search = page.locator('.directory-search input')
    await search.fill('Воскресенский')
    assert.equal(await cards.count(), 1)
    assert.equal(await page.locator('.memorials-grid').getAttribute('data-view'), 'album')
    await search.fill('')
    assert.equal(await page.locator('.home .hero').count(), 0)
    const email = await page.locator('.verify-banner__text').boundingBox()
    const resend = await page.locator('.verify-banner__btn').boundingBox()
    assert.ok(email.y + email.height <= resend.y || email.x + email.width <= resend.x)
    await page.locator('.verify-banner__btn').click()
    await page.getByText(/Не удалось отправить письмо/).first().waitFor()
    await page.locator('.verify-banner__close').click()
    for (const [i, mode] of ['grid', 'list', 'album', 'evening'].entries()) {
      await page.locator('.directory-views button').nth(i).click()
      await page.locator('[data-view=' + mode + ']').waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      assert.ok(await cards.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth + 1)))
    }
    await page.reload()
    await page.locator('[data-view=evening]').waitFor()
    await page.locator('.directory-search input').fill('1959 весенняя алена')
    assert.equal(await cards.count(), 1)
    assert.match(await page.locator('.directory-book').getAttribute('href'), /memorials\/1\?tab=memories$/)
    await page.locator('.home-demo-explore-link a').click()
    await page.locator('.demo-page [role=alert] button').click()
    await page.locator('.demo-family-card').click()
    assert.equal(await page.locator('.demo-member-name').innerText(), 'Oliver Kelly')
    single = true
    await page.goto('http://archive.test/app/')
    await cards.first().waitFor()
    assert.equal(await cards.count(), 1)
    assert.equal(await page.locator('.directory-views').count(), 0)
    assert.equal(await page.locator('.memorials-grid').getAttribute('data-view'), 'grid')
    console.log(engine.name(), width, 'directory, verification and demo passed')
  } finally { await browser.close() }
}
