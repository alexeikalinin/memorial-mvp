// All data, including writes and failures, stay in this local browser fixture.
import { chromium, webkit, expect } from '@playwright/test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'

const app = new URL('../frontend/dist/app/', import.meta.url)
const nodes = [1,2,3,4,5,-6].map(id => ({
  memorial_id: id, name: 'Тест ' + id, generation: id === 1 ? 0 : 1, is_card: id < 0,
}))
const edges = [2,3,4,-6].map(target => ({source:1,target,type:'child'}))
edges.push({source:3,target:5,type:'spouse'})

for (const [engine, width] of [[chromium,1280],[webkit,390]]) {
  const browser = await engine.launch()
  try {
    const page = await browser.newPage({viewport:{width,height:850}, isMobile:width<500, hasTouch:width<500})
    page.setDefaultTimeout(18000)
    let role = 'owner', fail = true, loads = 0
    const saved = {version:3,algorithm:'family-blocks-v1',nodePositions:{1:{x:17,y:42}}}
    let layout = saved
    const attempts = [], errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.addInitScript(() => localStorage.setItem('authToken','test-only'))
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname
      if (req.isNavigationRequest()) return route.fulfill({path:fileURLToPath(new URL('index.html',app))})
      if (url.hostname==='family.test' && /^\/app\/assets\/[\w.-]+$/.test(path))
        return route.fulfill({path:fileURLToPath(new URL(path.slice(5),app))})
      if (path.endsWith('/hub/notifications')) return route.fulfill({ json:{items:[], unread:0} })
      if (!path.includes('/api/')) return route.abort()
      if (req.method() === 'PATCH' && path.endsWith('/memorials/1')) {
        const body = req.postDataJSON()
        attempts.push(body)
        if (fail) return route.fulfill({status:503,json:{detail:'test'}})
        layout = body.tree_layout_json
      } else if (req.method() !== 'GET') return route.abort()
      if (path.endsWith('/full-tree')) loads++
      const json = path.endsWith('/auth/me') ? {id:10,email:'tester@example.test',email_verified:true,plan:'plus'}
        : path.endsWith('/memorials/1') ? {id:1,name:'Тест 1',owner_id:role==='owner'?10:11,current_user_role:role,tree_layout_json:layout}
        : path.endsWith('/full-tree') ? {root_id:1,nodes,edges}
        : path.includes('/signs') ? {items:[]} : []
      return route.fulfill({json})
    })
    await page.goto('http://family.test/app/memorials/1?tab=family')
    const oak = page.locator('.oak')
    const button = name => oak.getByRole('button',{name,exact:true})
    const start = button('Ручная расстановка'), save = button('Сохранить расстановку')
    const order = () => oak.locator('.oak-unit b').allTextContents()
    await start.waitFor()
    const press = control => width < 500 ? control.tap() : control.click()
    const before = await order()
    await press(start)
    await save.waitFor()
    await expect(oak.locator('.oak-unit .oak-person')).toHaveCount(6)
    await expect(page.locator('.tree-canvas')).toHaveCount(0)
    const cards = oak.locator('.oak-unit[data-movable]')
    await expect(cards).toHaveCount(3)
    const first = cards.first(), second = cards.nth(1)
    const move = async () => {
      if (width < 500) return first.locator('button').first().press('ArrowRight')
      await first.scrollIntoViewIfNeeded()
      const a = await first.boundingBox(), b = await second.boundingBox()
      await page.mouse.move(a.x+a.width/2,a.y+a.height/2)
      await page.mouse.down()
      await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10})
      await page.mouse.up()
    }
    await move()
    await expect.poll(order).not.toEqual(before)
    await press(button('Отмена'))
    await start.waitFor()
    await expect.poll(order).toEqual(before)
    assert.equal(attempts.length,0)
    await press(start)
    await save.waitFor()
    if (width < 500) await first.locator('.oak-shift button').last().tap()
    else await move()
    await expect.poll(order).not.toEqual(before)
    if (process.env.OAK_SHOTS) await oak.screenshot({path:process.env.OAK_SHOTS + '/manual-' + width + '.png'})
    const after = await order()
    await press(save)
    await expect(oak.getByRole('alert')).toBeVisible()
    assert.equal(loads,1)
    assert.deepEqual(await order(),after)
    fail = false
    await press(save)
    await start.waitFor()
    assert.deepEqual(Object.keys(attempts.at(-1)),['tree_layout_json'])
    assert.deepEqual(layout.nodePositions,saved.nodePositions)
    assert.deepEqual(layout.oakRows.flat().sort(),['2','3','4','5'])
    await page.reload()
    await start.waitFor()
    assert.deepEqual(await order(),after)
    await press(start)
    await save.waitFor()
    await press(button('Упорядочить дерево'))
    await press(save)
    await start.waitFor()
    assert.deepEqual(await order(),before)
    assert.deepEqual(layout.oakRows,[])
    role='viewer'
    await page.reload()
    await oak.waitFor()
    await expect(start).toHaveCount(0)
    assert.deepEqual(errors,[])
    console.log('PASS',engine.name(),width,'same oak, reorder, cancel, error, retry, reload, reset, role')
  } finally { await browser.close() }
}
