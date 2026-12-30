// Opt-in check against mobile.integration.readiness_server on loopback only.
// Serve the built frontend/dist on port 4189. No provider keys are needed.
import { chromium, webkit, devices, expect } from '@playwright/test'
import assert from 'node:assert/strict'

const api = 'http://127.0.0.1:8001'
const app = 'http://127.0.0.1:4189/app/'
const stories = '/api/v1/memorials/1/memories'
const views = [[chromium, 'Desktop Chrome'], [webkit, 'iPhone 12'], [chromium, 'Pixel 5']]
  .filter(([, name]) => !process.argv[2] || process.argv.slice(2).includes(name))
assert.ok(views.length, 'Pass device names from the views list, or omit to run all')
const browsers = []
const pages = []

async function login() {
  const res = await fetch(api + '/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'mobile-qa@example.com', password: 'MobileTest123!' }),
  })
  assert.equal(res.status, 200, 'Start the disposable readiness API first')
  const { access_token } = await res.json()
  assert.ok(access_token)
  return access_token
}

async function open([engine, name], token) {
  const browser = await engine.launch()
  browsers.push(browser)
  const page = await browser.newPage(devices[name])
  pages.push(page)
  page.setDefaultTimeout(30000)
  await page.addInitScript(value => localStorage.setItem('authToken', value), token)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== new URL(app).origin) return route.abort()
    if (route.request().isNavigationRequest()) return route.fulfill({ response: await route.fetch({ url: app }) })
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({ response: await route.fetch({ url: api + url.pathname + url.search }) })
    }
    return route.continue()
  })
  await page.goto(app + 'memorials/1', { waitUntil: 'domcontentloaded' })
  await page.locator('[data-tour=tab-memories]').click()
  await page.getByText('Большая семейная история', { exact: true }).first().waitFor()
  console.log(name, 'ready')
  return { page, name }
}

try {
  const reader = await login()
  const writer = await login()
  const clients = []
  for (const view of views) clients.push(await open(view, reader))
  const title = 'Запись из другой сессии ' + Date.now()
  const saved = await fetch(api + stories, {
    method: 'POST', headers: { Authorization: 'Bearer ' + writer, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, content: 'На рыбалке мы увидели зимородка.' }),
  })
  assert.equal(saved.status, 201)
  const results = await Promise.all(clients.map(async ({ page, name }) => {
    const item = page.getByText(title, { exact: true }).first()
    const visibleWithin = timeout => item.waitFor({ timeout }).then(() => true, error => {
      if (error.name !== 'TimeoutError') throw error
      return false
    })
    const within65s = await visibleWithin(65000)
    await page.locator('[data-tour=tab-media]').click()
    await page.locator('[data-tour=tab-memories]').click()
    const onReturn = await visibleWithin(5000)
    await page.reload()
    await page.locator('[data-tour=tab-memories]').click()
    await expect(item).toBeVisible({ timeout: 15000 })
    return { name, within65s, onReturn, afterReload: true }
  }))
  console.table(results)
  assert.ok(results.every(row => row.within65s), 'The open list did not refresh automatically')
  assert.ok(results.every(row => row.onReturn), 'The list is stale when returning to Memories')
} finally {
  await Promise.all(pages.map(page => page.unrouteAll({ behavior: 'wait' })))
  await Promise.all(browsers.map(browser => browser.close()))
}
