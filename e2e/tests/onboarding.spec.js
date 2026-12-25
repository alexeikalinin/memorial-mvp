import { test, expect } from '@playwright/test'
import { createMemorial, uniqueEmail, uniqueUsername } from './helpers.js'

// Close the introduction before exercising the creation form.
test.beforeEach(async ({ page }) => {
  await page.goto('/register')
  await page.fill('[name=email]', uniqueEmail())
  await page.fill('[name=username]', uniqueUsername())
  await page.fill('[name=password]', 'TestPass123!')
  await page.click('button[type=submit]')
  await page.locator('.tutorial-skip').click()
  await page.waitForURL('/memorials/new')
})

test('Registration opens a blank first memorial', async ({ page }) => {
  await expect(page.locator('[name=surname]')).toHaveValue('')
  await expect(page.locator('[name=voice_gender]').first()).toBeAttached()
})

test('Returning home offers creation to a new account', async ({ page }) => {
  await page.goto('/')
  await page.locator('.hero-cta a[href="/memorials/new"]').click()
  await page.locator('.tutorial-skip, [name=surname]').first().waitFor({state:'attached'})
  if (await page.locator('.tutorial-skip').isVisible()) await page.locator('.tutorial-skip').click()
  await expect(page).toHaveURL(/memorials\/new$/)
})

test('Family tree is directly accessible after creation', async ({ page }) => {
  await createMemorial(page)
  await page.click('[data-tour=tab-family]')
  await expect(page.locator('.oak')).toBeVisible()
})

test('Chat is available from the first memorial', async ({ page }) => {
  await createMemorial(page)
  await page.click('[data-tour=tab-chat]')
  await expect(page.locator('[data-tour=tab-chat]')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.evaluate(() => localStorage.getItem('onboarding_chat_tried'))).toBe('1')
})
