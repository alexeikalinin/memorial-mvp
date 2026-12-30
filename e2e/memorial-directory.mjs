// Run after the frontend build. All requests stay inside Playwright.
import { chromium, webkit } from '@playwright/test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
const records = [
  { id: 1, current_user_role:'owner', name: 'Алёна Лесная', maiden_name: 'Весенняя', birth_date: '1959-01-01' },
  { id: 2, current_user_role:'viewer', name: 'Пётр Александрович Воскресенский', memories_count: 7, cover_photo_id: 20 },
]
for (const [engine, width] of [[webkit, 320], [chromium, 390], [webkit, 768], [chromium, 1280]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 812 }, hasTouch: width < 500, isMobile: width < 500 })
    await page.addInitScript(() => {
      localStorage.setItem('authToken', 'synthetic-only')
      localStorage.setItem('demo_tutorial_v1', 'done')
    })
    let single = false
    await page.route(/^https?:/, route => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (request.isNavigationRequest()) return route.fulfill({ path: fileURLToPath(new URL('index.html', app)) })
      if (/^\/app\/assets\/[\w.-]+$/.test(path)) {
        return route.fulfill({ path: fileURLToPath(new URL(path.slice(5), app)) })
      }
      if (path.endsWith('/hub/notifications')) return route.fulfill({ json:{items:[], unread:0} })
      if (!path.includes('/api/')) return route.abort()
      if (path.endsWith('/media/portrait/2/cover.jpg')) {
        return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><circle cx="50" cy="50" r="20"/></svg>'})
      }
      if (path.endsWith('/auth/resend-verification')) return route.fulfill({ status: 503, json: {} })
      const json = path.endsWith('/auth/me') ? { id: 1, email: 'long-address-for-the-mobile-verification-banner@example.test', email_verified: false }
        : path.endsWith('/memorials/') ? (single ? records.slice(0, 1) : records) : []
      return route.fulfill({ json })
    })
    await page.goto('http://archive.test/app/')
    const cards = page.locator('.memorial-card')
    await cards.first().waitFor()
    assert.equal(await page.locator('.memorials-grid').getAttribute('data-view'), 'album')
    assert.equal(await page.locator('.directory-views').inputValue(), 'album')
    assert.equal(await page.locator('.directory-views option:checked').innerText(), 'Портреты')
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
    for (const mode of ['grid', 'list', 'album', 'evening']) {
      await page.locator('.directory-views').selectOption(mode)
      await page.locator('[data-view=' + mode + ']').waitFor()
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
      assert.ok(await cards.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth + 1)))
    }
    await page.reload()
    await page.locator('[data-view=evening]').waitFor()
    await page.locator('.directory-search input').fill('1959 весенняя алена')
    assert.equal(await cards.count(), 1)
    assert.match(await page.locator('.directory-book').getAttribute('href'), /memorials\/1\?tab=memories$/)
    await page.getByRole('button',{name:'Мои',exact:true}).click()
    await page.locator('.directory-search input').fill('')
    assert.equal(await cards.count(),1)
    await page.getByRole('button',{name:'Доступные',exact:true}).click()
    assert.equal(await cards.count(),1)
    await page.getByRole('button',{name:'Все',exact:true}).click()
    await page.locator('.account-menu > summary').click()
    assert.equal(await page.locator('.nav-auth .profile-group, .nav-auth .profile-preferences').count(), 3)
    assert.equal(await page.locator('.nav-auth a[href*="kin"]').count(), 0)
    await page.locator('.account-menu > summary').click()
    await page.locator('.directory-search input').fill('Лесная')
    await page.getByRole('button',{name:'Публичные',exact:true}).click()
    const publicInput=page.locator('.kin form input').first()
    await publicInput.waitFor()
    assert.equal(await publicInput.inputValue(), 'Лесная')
    assert.equal(await page.locator('.directory-search input').count(), 0)
    await page.getByRole('button',{name:'Свои и доступные'}).click()
    assert.equal(await page.locator('.directory-search input').inputValue(), 'Лесная')
    await page.goto('http://archive.test/app/demo')
    await page.waitForURL(/\/app\/?$/)
    single = true
    await page.goto('http://archive.test/app/')
    await cards.first().waitFor()
    assert.equal(await cards.count(), 1)
    assert.equal(await page.locator('.directory-views').count(), 0)
    assert.equal(await page.locator('.memorials-grid').getAttribute('data-view'), 'grid')
    console.log(engine.name(), width, 'directory, filters and verification passed')
  } finally { await browser.close() }
}
