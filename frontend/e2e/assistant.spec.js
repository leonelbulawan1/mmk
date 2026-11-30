import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => { await signIn(page); await page.goto('/assistant') })

test('preview shows what the beneficiary can see, answers, and starts a new chat', async ({ page }) => {
  await page.getByLabel('Preview as').selectOption({ index: 1 })
  await expect(page.getByTitle('Access permissions')).toContainText(/\d+ (entry|entries) · \d+ letters?/)
  await page.getByLabel('Question').fill('What did the letters to me say?')
  await page.getByRole('button', { name: 'Ask' }).click()
  await expect(page.locator('.fade-in').last()).toContainText(/letter/i)
  await page.getByRole('button', { name: 'New chat' }).click()
  await expect(page.getByText('What would you like to remember?')).toBeVisible()
  await page.reload()
  await expect(page.getByText('What would you like to remember?')).toBeVisible()  // stays new after reload
})
