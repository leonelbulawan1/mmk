import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => { await signIn(page); await page.goto('/access') })

test('a level explains itself in a window, and titles open the entry', async ({ page }) => {
  await expect(page.locator('thead th').nth(1)).toContainText(/full text|summary|date only|letter|Nothing/)
  await page.locator('tbody td:not(:first-child) button').first().click()
  const why = page.getByRole('dialog')
  await expect(why.getByText(/decision\(/)).toBeVisible()
  await why.getByRole('button', { name: 'Close' }).click()
  await page.locator('tbody tr').filter({ hasText: 'Garden' }).getByRole('button', { name: /^Garden,/ }).click()
  await expect(page.getByRole('dialog').getByText('Diary entry')).toBeVisible()
  await expect(page).toHaveURL(/\/policy\?view=access/)
})

test('names stay at the top while the table scrolls', async ({ page }) => {
  const box = page.getByTestId('access-scroll')
  await box.evaluate((el) => { el.scrollTop = 400 })
  await expect(page.locator('thead th').first()).toBeInViewport()
})

test('same layout as the Entry page: letters by recipient, diary by year, one search box', async ({ page }) => {
  const rows = page.locator('tbody td[colspan]')
  await expect(rows.first()).toHaveText('Letters')
  await expect(rows.nth(1)).toHaveText(/^To /)
  await expect(page.locator('tbody td[colspan]', { hasText: 'Diary entries' })).toHaveCount(1)
  await expect(page.locator('tbody td[colspan]').filter({ hasText: /^\d{4}$/ }).first()).toBeVisible()
  await page.getByRole('tab', { name: 'Letters' }).click()
  await expect(page.locator('tbody td[colspan]').first()).toHaveText(/^To /)  // no heading inside a tab
  await page.getByRole('tab', { name: 'Diary' }).click()
  const box = page.getByLabel('Search entries and letters')
  await page.locator('main').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('/')
  await expect(box).toBeFocused()
  await box.fill('garden')
  await expect(page.locator('tbody tr').filter({ hasText: 'Garden' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear search' }).click()
  await expect(box).toHaveValue('')
  await expect(page.getByRole('button', { name: /: Hidden$/ }).first()).toHaveText('—')  // hidden is a quiet dash
})

test('Access is a tab of Legacy policy, not a menu item', async ({ page }) => {
  await expect(page).toHaveURL(/\/policy\?view=access/)
  await expect(page.getByRole('navigation').getByRole('link', { name: 'Access permissions' })).toHaveCount(0)
  await page.getByRole('tab', { name: 'Policy' }).click()
  await expect(page.getByLabel('Policy source')).toBeVisible()
})
