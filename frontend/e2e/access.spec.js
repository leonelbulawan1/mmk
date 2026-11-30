import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => { await signIn(page); await page.goto('/access') })

test('a level explains itself in a window, and titles open the entry', async ({ page }) => {
  await expect(page.locator('thead th').nth(1)).toContainText(/full text|summary|date only|letter|Nothing/)
  await page.locator('tbody td:not(:first-child) button').first().click()
  const why = page.getByRole('dialog')
  await expect(why.getByText(/decision\(/)).toBeVisible()
  await why.getByRole('button', { name: 'Close' }).click()
  await page.locator('tbody tr').filter({ hasText: 'Garden' }).getByRole('button', { name: 'Garden', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('Diary entry')).toBeVisible()
  await expect(page).toHaveURL(/\/access/)
})

test('names stay at the top while the table scrolls', async ({ page }) => {
  const box = page.getByTestId('access-scroll')
  await box.evaluate((el) => { el.scrollTop = 400 })
  await expect(page.locator('thead th').first()).toBeInViewport()
})

test('letters come first, diary by year, and filters narrow the list', async ({ page }) => {
  const sections = page.locator('tbody td[colspan]')
  await expect(sections.first()).toHaveText('Letters')
  await expect(sections.nth(1)).toHaveText(/^Diary · \d{4}$/)
  await page.getByRole('tab', { name: 'Letters' }).click()
  await expect(page.locator('tbody td[colspan]')).toHaveCount(1)
  await page.getByRole('tab', { name: 'Diary' }).click()
  await page.getByLabel('Search entries and letters').fill('garden')
  await expect(page.locator('tbody tr').filter({ hasText: 'Garden' })).toHaveCount(1)
  await page.getByLabel('Search entries and letters').fill('')
  await expect(page.getByRole('button', { name: /: Hidden$/ }).first()).toHaveText('—')  // hidden is a quiet dash
})
