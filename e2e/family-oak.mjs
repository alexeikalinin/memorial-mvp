// Run after the frontend build. No development server or real API is contacted.
import { chromium, webkit } from '@playwright/test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
const nodes = [], edges = []
function branch(generation, parents = []) {
  const members = []
  for (let i = 0; i < (generation === 4 ? 1 : 2); i++) {
    const id = nodes.length + 1
    nodes.push({ memorial_id: id, name: id === 98 ? 'Соколова Дарья Игоревна' : 'Иванов Пётр Павлович',
      generation, birth_year: 1920 + generation * 24, death_year: generation ? null : 1998 })
    members.push(id)
  }
  parents.forEach(source => edges.push({ source, target: members[0], type: 'child' }))
  if (generation === 4) return
  edges.push({ source: members[0], target: members[1], type: 'spouse' })
  for (let i = 0; i < (generation < 2 ? 3 : 2); i++) branch(generation + 1, members)
}
branch(0)
nodes[90].name = 'Александрова-Воскресенская Александра Константиновна'
Object.assign(nodes[0], { name: 'Петров Андрей Николаевич', gender: 'male' })
Object.assign(nodes[1], { name: 'Петрова Анна Игоревна', gender: 'female' })
Object.assign(nodes[2], { name: 'Петров Виктор Андреевич', gender: 'male' })

for (const [engine, width] of [[chromium, 1440], [webkit, 390]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 }, isMobile: width < 500, hasTouch: width < 500 })
    page.setDefaultTimeout(18000)
    await page.addInitScript(() => localStorage.setItem('authToken', 'synthetic-only'))
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname
      if (req.isNavigationRequest()) return route.fulfill({ path: fileURLToPath(new URL('index.html', app)) })
      if (url.hostname === 'family.test' && /^\/app\/assets\/[\w.-]+$/.test(path)) {
        return route.fulfill({ path: fileURLToPath(new URL(path.slice(5), app)) })
      }
      if (path.endsWith('/hub/notifications')) return route.fulfill({ json:{items:[], unread:0} })
      if (!path.includes('/api/') || req.method() !== 'GET') return route.abort()
      const id = Number(path.match(/\/memorials\/(\d+)$/)?.[1])
      const json = path.endsWith('/auth/me') ? { id: 1, email: 'qa@example.test', email_verified: true, plan: 'plus' }
        : id ? { id, name: nodes[id - 1].name, owner_id: 1, current_user_role: id === 1 ? 'owner' : 'viewer' }
        : path.endsWith('/full-tree') ? { root_id: 1, nodes, edges }
        : path.includes('/signs') ? { items: [] } : []
      return route.fulfill({ json })
    })
    await page.goto('http://family.test/app/memorials/1?tab=family')
    const oak = page.locator('.oak')
    await oak.waitFor()
    if (width < 500) await oak.locator('.oak-modes button').first().tap()
    await oak.locator('.oak-unit').first().waitFor()
    assert.equal(await oak.locator('.oak-unit .oak-person').count(), 22)
    const card = name => oak.locator('.oak-unit .oak-person').filter({ hasText: name })
    const press = button => width < 500 ? button.tap() : button.click()
    const father = card(nodes[0].name), mother = card(nodes[1].name), son = card(nodes[2].name)
    await press(father)
    assert.equal(await oak.locator('dialog[open]').count(), 0)
    assert.equal(await son.locator('.oak-kinship').innerText(), 'Сын')
    await press(son)
    assert.equal(await oak.locator('dialog[open]').count(), 0)
    assert.equal(await son.getAttribute('aria-pressed'), 'true')
    assert.equal(await son.locator('.oak-kinship').textContent(), '')
    assert.equal(await son.locator('b').textContent(), nodes[2].name)
    assert.equal(await father.locator('.oak-kinship').innerText(), 'Отец')
    assert.equal(await mother.locator('.oak-kinship').innerText(), 'Мать')
    await press(son)
    await oak.getByRole('dialog').getByText('Родители').waitFor()
    await oak.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await oak.getByText('Раскрыть все').click()
    assert.equal(await oak.locator('.oak-unit .oak-person').count(), 98)
    const names = await oak.locator('.oak-unit b').allTextContents()
    const longName = oak.locator('.oak-unit .oak-person').filter({ hasText: 'Александрова-Воскресенская' })
    assert.ok((await longName.getAttribute('aria-label')).includes(nodes[90].name))
    assert.deepEqual(names.sort(), nodes.map((n,i) => i===90?'Александрова-Воскресенская Александра К.':n.name).sort())
    assert.ok(await oak.locator('.oak-unit b').evaluateAll(elements => elements.every(el =>
      el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1 &&
      el.getBoundingClientRect().bottom <= el.nextElementSibling.getBoundingClientRect().top + 1)))
    await oak.getByText('Свернуть все').click()
    await oak.getByRole('searchbox').fill('Дарья')
    await oak.locator('.oak-results button').click()
    const dialog = oak.getByRole('dialog')
    await dialog.waitFor()
    assert.equal(await dialog.locator('.oak-primary').count(), 0)
    await dialog.getByText('Показать в дереве').click()
    assert.equal(await oak.locator('.oak-person[aria-pressed=true] b').innerText(), nodes[97].name)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await press(oak.getByRole('button', { name: 'Список', exact: true }))
    assert.equal(await oak.locator('.oak-generations section').count(), 5)
    assert.equal(await oak.locator('.oak-generations .oak-person').count(), 98)
    await press(oak.locator('.oak-generations .oak-person').first())
    await dialog.waitFor()
    await press(dialog.getByText('Показать в дереве'))
    await oak.locator('.oak-unit').first().waitFor()
    assert.equal(await oak.locator('.oak-guide').evaluate(el => el.open), false)
    await press(oak.locator('.oak-guide summary'))
    await oak.locator('.oak-key').waitFor()
    console.log(engine.name(), width, 'family tab passed')
  } finally { await browser.close() }
}
