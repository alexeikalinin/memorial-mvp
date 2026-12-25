import { test, expect } from '@playwright/test'
import { uniqueEmail, uniqueUsername } from './helpers.js'

// The old /demo route now redirects home. Test the real registration journey.
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/register')
  await page.fill('[name=email]', uniqueEmail())
  await page.fill('[name=username]', uniqueUsername())
  await page.fill('[name=password]', 'TestPass123!')
  await page.click('button[type=submit]')
  await expect(page.locator('dialog.cinema')).toBeVisible()
})

test('Welcome has eight frames, a visible brand and a loaded cover', async ({ page }) => {
  await expect(page.locator('.cinema-meter b')).toHaveCount(8)
  await expect(page.locator('.cinema-row img')).toBeVisible()
  await expect.poll(() => page.locator('.cinema-scene img').evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
})

test('All seven chapters lead to the blank form', async ({ page }) => {
  for (let i = 1; i <= 7; i++) {
    await page.locator('.tutorial-next').click()
    await expect(page.locator('.cinema-meter .past')).toHaveCount(i)
    await expect(page.locator('#cinema-title')).not.toBeEmpty()
  }
  await page.locator('.tutorial-next').click()
  await expect(page).toHaveURL('/memorials/new')
  await expect(page.locator('[name=surname]')).toHaveValue('')
})

test('Previous returns to the introduction', async ({ page }) => {
  const title = page.locator('#cinema-title')
  const intro = await title.innerText()
  await page.locator('.tutorial-next').click()
  await page.locator('.tutorial-prev').click()
  await expect(title).toHaveText(intro)
})

test('Arrow keys navigate both ways', async ({ page }) => {
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.cinema-meter .past')).toHaveCount(1)
  await page.keyboard.press('ArrowLeft')
  await expect(page.locator('.cinema-meter .past')).toHaveCount(0)
})

test('Reduced motion starts paused and playback can be toggled', async ({ page }) => {
  const pause = page.locator('.cinema-pause')
  await expect(pause).toHaveAccessibleName(/Продолжить|Resume/)
  await pause.click()
  await expect(pause).toHaveAccessibleName(/Пауза|Pause/)
  await pause.click()
  await expect(pause).toHaveAccessibleName(/Продолжить|Resume/)
})

test('Skip returns to creation with privacy enabled', async ({ page }) => {
  await page.locator('.tutorial-skip').click()
  await expect(page).toHaveURL('/memorials/new')
  await expect(page.locator('[name=is_public]')).not.toBeChecked()
})

test('Finished introduction stays closed on refresh', async ({ page }) => {
  await page.locator('.tutorial-skip').click()
  await expect(page).toHaveURL('/memorials/new')
  await page.reload()
  await expect(page.locator('[name=surname]')).toBeVisible()
  await expect(page.locator('dialog.cinema')).toHaveCount(0)
})
