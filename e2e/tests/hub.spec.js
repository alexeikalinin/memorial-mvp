import {test,expect} from '@playwright/test'
import {registerUser,uniqueEmail,uniqueUsername} from './helpers.js'

test('Two accounts · exact match, private controls, moderation and receipts',async({page,browser})=>{
  test.setTimeout(120000)
  const other=await browser.newPage({viewport:{width:360,height:760}})
  const surname='Архив'+Date.now()
  async function prepare(p){
    await registerUser(p,{email:uniqueEmail(),username:uniqueUsername(),fullName:'Example',password:'testpassword123'})
    await p.goto('/memorials/new')
    await p.fill('#surname',surname)
    await p.fill('#given_name','Пример')
    await p.check('[name=no_patronymic]')
    await p.fill('#birth_city','Минск')
    await p.fill('#birth_date','01011930')
    await p.fill('#death_date','01012000')
    await expect(p.locator('#exact-match')).toHaveCount(0)
  }
  try{
    await prepare(page)
    await page.check('[name=is_public]')
    await page.click('button[type=submit]')
    await page.waitForURL(/memorials\/\d+/)
    const id=page.url().match(/memorials\/(\d+)/)[1]
    await page.goto('/kin?tab=settings&source='+id)
    await expect(page.getByText('Публичный в поиске')).toBeVisible()
    await expect(page.getByText('Имя, фамилия, ID, код или ссылка')).toHaveCount(0)
    await prepare(other)
    await other.click('button[type=submit]')
    await expect(other.locator('#exact-match')).toBeVisible()
    await other.goto('/kin')
    await other.locator('.kin form input').first().fill(surname)
    await other.click('.kin form button.primary')
    await other.getByRole('button',{name:new RegExp(surname)}).click()
    await other.getByText('Поделиться воспоминанием').click()
    await other.locator('.kin textarea').fill('Пример воспоминания для проверки')
    await other.getByText('Отправить на проверку').click()
    await expect(other.getByText('Воспоминание отправлено владельцу на проверку')).toBeVisible()
    await page.click('.hub-bell')
    await page.getByText('Рассмотреть →').click()
    await page.getByText('Опубликовать',{exact:true}).click()
    await expect(page.getByText('Решение сохранено')).toBeVisible()
    await other.click('.hub-bell')
    await expect(other.getByText('Ваше воспоминание опубликовано')).toBeVisible()
    await other.getByText('Настройки и памятные даты').click()
    await expect(other.getByText('Поздравление в мой день рождения')).toBeVisible()
    expect(await other.locator('.hub-sheet').evaluate(d=>d.scrollWidth-d.clientWidth)).toBeLessThanOrEqual(1)
  }finally{await other.close()}
})
