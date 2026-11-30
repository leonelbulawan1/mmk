import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => { await signIn(page); await page.goto('/policy') })

test('line numbers match the real lines and scroll with the text', async ({ page }) => {
  const box = page.getByLabel('Policy source')
  await expect(box).toHaveAttribute('wrap', 'off')  // long lines scroll sideways instead of wrapping
  const lines = (await box.inputValue()).split('\n').length
  const gutter = page.getByTestId('policy-gutter')
  await expect(gutter.locator('div').last()).toHaveText(String(lines))
  await box.fill((await box.inputValue()) + '\n'.repeat(40))
  await box.evaluate((el) => { el.scrollTop = 240 })
  await expect.poll(() => gutter.evaluate((el) => el.style.transform)).toContain('-240px')
})

test('rules use plain labels; a sample asks before replacing unsaved rules', async ({ page }) => {
  await expect(page.getByText('Allow', { exact: true }).first()).toBeVisible()
  await page.getByLabel('Policy source').fill('allow maria verbatim access to entries;')
  await page.getByRole('button', { name: /Family Basics/ }).click()
  await expect(page.getByRole('dialog', { name: 'Replace your rules?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep my rules' }).click()
  await expect(page.getByLabel('Policy source')).toHaveValue('allow maria verbatim access to entries;')
})

test('leaving with unsaved changes asks first', async ({ page }) => {
  await page.getByLabel('Policy source').fill('allow maria verbatim access to entries;')
  await page.getByRole('navigation').getByRole('link', { name: 'Dashboard' }).click()
  await expect(page.getByRole('dialog', { name: 'Discard changes?' })).toBeVisible()
  await page.getByRole('button', { name: 'Keep editing' }).click()
  await expect(page).toHaveURL(/\/policy/)
  await page.getByRole('tab', { name: 'Access' }).click()  // the Access tab keeps the edits
  await page.getByRole('tab', { name: 'Policy' }).click()
  await expect(page.getByLabel('Policy source')).toHaveValue('allow maria verbatim access to entries;')
})
