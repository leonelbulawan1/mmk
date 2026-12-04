import { expect, test } from '@playwright/test'
import { OWNER } from './helpers'

async function login(page, remember) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill(OWNER.password)
  if (remember) await page.getByLabel('Keep me signed in').check()
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/dashboard/)
}

test('"Keep me signed in" survives closing the tab', async ({ context, page }) => {
  await login(page, true)
  await page.close()
  const again = await context.newPage()  // a new tab, like reopening the site
  await again.goto('/dashboard')
  await expect(again).toHaveURL(/\/dashboard/)
  await expect(again.getByRole('heading', { level: 1 })).toBeVisible()
})

test('without it, closing the tab signs you out', async ({ context, page }) => {
  await login(page, false)
  await page.close()
  const again = await context.newPage()
  await again.goto('/dashboard')
  await expect(again).toHaveURL(/\/login/)
})

test('a sleeping server does not sign you out', async ({ context, page }) => {
  await login(page, true)
  await page.close()
  // Render's free server takes a while to wake: the first answers fail, then it answers.
  let fails = 2
  await context.route('**/api/auth/me', (route) => (fails-- > 0
    ? (fails === 1 ? route.abort('connectionrefused') : route.fulfill({ status: 503, body: '' }))
    : route.continue()))
  const again = await context.newPage()
  await again.goto('/dashboard')
  await expect(again.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 20_000 })
  await expect(again).toHaveURL(/\/dashboard/)
})

test('a rejected token signs you out', async ({ context, page }) => {
  await login(page, true)
  await page.close()
  await context.route('**/api/auth/me', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: '{"detail":"expired"}' }))
  const again = await context.newPage()
  await again.goto('/dashboard')
  await expect(again).toHaveURL(/\/login/)
})
