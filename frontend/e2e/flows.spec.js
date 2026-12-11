// The prototype's user flows (MINI DIARY Task 1.06): write a letter with a recipient and time;
// Access Denied; Release Date Not Reached.
import { expect, test } from '@playwright/test'
import { BENEFICIARY, openWriter, signIn } from './helpers'

test('an area the account cannot open shows Access Denied', async ({ page }) => {
  await signIn(page, BENEFICIARY)
  await page.goto('/entries')
  await expect(page.getByRole('heading', { name: 'Access Denied' })).toBeVisible()
  await expect(page.getByText('This account can’t access this area.')).toBeVisible()
  await page.getByRole('button', { name: 'Return to Sign In' }).click()
  await expect(page).toHaveURL(/\/login/)
})

test('a letter set for a date and time waits: Release Date Not Reached', async ({ page }) => {
  const tomorrow = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' })
  await signIn(page)
  await openWriter(page, 'Letter')
  const w = page.getByRole('dialog', { name: 'Write Letter' })
  await w.locator('#to').selectOption('maria')
  await w.getByLabel('Delivery date').fill(tomorrow)
  await w.getByLabel('Delivery time').fill('08:00')
  await w.getByPlaceholder('Letter title').fill('Morning note')
  await w.getByPlaceholder('Dear…').fill('Good morning, Maria.')
  await w.getByRole('button', { name: 'Send letter' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Send/ }).last().click()
  await expect(page.getByText(/8:00 AM/).first()).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).first().click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out' }).click()
  await signIn(page, BENEFICIARY)
  await page.goto('/letters')
  const row = page.getByRole('link', { name: /Morning note/ })
  await expect(row).toContainText('8:00 AM')
  await row.click()
  await expect(page.getByRole('heading', { name: 'Release Date Not Reached' })).toBeVisible()
  await expect(page.getByText('This letter isn’t available yet.')).toBeVisible()
  await expect(page.getByText('Good morning, Maria.')).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to Letters' }).click()
  await expect(page).toHaveURL(/\/letters$/)
})
