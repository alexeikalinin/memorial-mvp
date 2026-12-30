import { test, expect } from '@playwright/test'
import { uniqueEmail, uniqueUsername } from './helpers.js'

async function account(page) {
  const credentials = { email: uniqueEmail(), password: 'TestPass123!' }
  const created = await page.request.post('/api/v1/auth/register', {
    data: { ...credentials, username: uniqueUsername(), full_name: 'Тестовый пользователь' },
  })
  expect(created.ok()).toBeTruthy()
  const login = await page.request.post('/api/v1/auth/login', { data: credentials })
  const { access_token } = await login.json()
  expect(access_token).toBeTruthy()
  await page.addInitScript(token => localStorage.setItem('authToken', token), access_token)
  return { Authorization: 'Bearer ' + access_token }
}

test('Visibility across two accounts, closed link, review and sent receipt', async ({page, browser}) => {
  test.setTimeout(120000)
  const other = await browser.newPage({ viewport: { width: 393, height: 852 } })
  try {
    const headers = await account(page)
    const otherHeaders=await account(other)
    const maiden = 'Вьюгина' + Date.now()
    const result = await page.request.post('/api/v1/memorials/', {
      headers, data: {name:'Луговая Лада', maiden_name:maiden, birth_city:'Орёл',
        birth_date:'1950-01-02T00:00:00', death_date:'2020-06-07T00:00:00'},
    })
    expect(result.ok()).toBeTruthy()
    const {id} = await result.json()
    await page.goto('/?profile=account')
    await expect(page.getByText('Скачать архив')).toBeVisible()
    await page.locator('.account-menu > summary').click()
    await page.goto('/memorials/'+id)
    await page.locator('.memory-more > summary').click()
    await expect(page.locator('.memory-tools strong')).toHaveText([
      'Сведения и оформление', 'Диалог и голос', 'Доступ и участники',
    ])
    await page.getByText('Видимость и разрешения').click()
    await other.goto('/kin')
    const input=other.locator('.kin form input').first()
    for (const mode of ['Публичный','По ссылке','Закрытый']) {
      await page.getByRole('button',{name:mode,exact:true}).click()
      if (mode==='Закрытый') await page.getByLabel('Разрешить запросы по ссылке').check()
      await page.getByRole('button',{name:'Сохранить настройки'}).click()
      await expect(page.getByText('Настройки сохранены')).toBeVisible()
      if(mode==='По ссылке') {
        // Return to a result list opened while the page was public.
        await other.evaluate(()=>window.dispatchEvent(new Event('focus')))
        await expect(other.getByText(/Совпадений нет/)).toBeVisible({timeout:15000})
        await expect(other.locator('body')).not.toContainText('Луговая')
      }
      await input.fill(maiden)
      const pending=other.waitForResponse(r=>r.url().includes('/kin/search?'))
      await other.locator('.kin form button.primary').click()
      const response=await pending
      expect(response.ok()).toBeTruthy()
      expect(new URL(response.url()).searchParams.get('public_only')).toBe('true')
      const matches = (await response.json()).map(m=>m.id)
      expect(matches).toEqual(mode==='Публичный'?[id]:[])
      if(mode==='Публичный')await expect(other.getByRole('button',{name:/Луговая/})).toBeVisible()
      else await expect(other.getByText(/Совпадений нет/)).toBeVisible()
      if(mode!=='Публичный')await input.fill('')
    }
    await other.goto('/m/'+id)
    await expect(other.locator('body')).not.toContainText('Луговая')
    await other.getByRole('button',{name:'Запросить доступ',exact:true}).click()
    await expect(other.getByText(/Запрос отправлен/)).toBeVisible()
    await other.locator('.hub-bell').click()
    await other.getByText('Заявки и приглашения',{exact:false}).click()
    await other.getByRole('button',{name:'Отправленные'}).click()
    await expect(other.getByText(/Ожидает ответа/)).toBeVisible()
    await expect(other.locator('body')).not.toContainText('Луговая')
    await page.locator('.hub-bell').click()
    await page.getByText('Рассмотреть →').click()
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click()
    await expect(page.getByText('Решение сохранено')).toBeVisible()
    await other.goto('/memorials/'+id)
    await expect(other.locator('main')).toContainText('Луговая')
    await expect(other.locator('.memory-more')).toHaveCount(0)
    const visitor=await other.request.get('/api/v1/auth/me',{headers:otherHeaders})
    const user=await visitor.json()
    const revoke=await page.request.delete('/api/v1/memorials/'+id+'/access/'+user.id,{headers})
    expect(revoke.ok()).toBeTruthy()
    await other.evaluate(()=>window.dispatchEvent(new Event('focus')))
    await expect(other.getByText('Закрытый мемориал',{exact:true})).toBeVisible({timeout:15000})
    await expect(other.locator('body')).not.toContainText('Луговая')
  } finally { await other.close() }
})

test('Saved memorials refresh on return after the owner closes a page', async ({page, browser}) => {
  const visitor = await browser.newPage()
  try {
    const headers = await account(page)
    const guest = await account(visitor)
    const personal = await visitor.request.post('/api/v1/memorials/', {
      headers: guest, data: {name: 'Своя страница'},
    })
    expect(personal.ok()).toBeTruthy()
    const created = await page.request.post('/api/v1/memorials/', {
      headers, data: {name: 'Васильева Вероника', is_public: true, death_date: '2021-01-01T00:00:00'},
    })
    expect(created.ok()).toBeTruthy()
    const {id} = await created.json()
    const saved = await visitor.request.put('/api/v1/hub/favorites/' + id, {headers: guest})
    expect(saved.ok()).toBeTruthy()
    await visitor.goto('/')
    await visitor.getByRole('button', {name:'Избранное', exact:true}).click()
    const list = visitor.locator('.memorials-grid')
    await expect(list).toContainText('Васильева Вероника')
    const closed = await page.request.patch('/api/v1/memorials/' + id, {
      headers, data: {is_public: false},
    })
    expect(closed.ok()).toBeTruthy()
    await visitor.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect(list).toContainText('Здесь пока нет мемориалов', {timeout: 15000})
    await expect(list).not.toContainText('Васильева')
  } finally { await visitor.close() }
})
