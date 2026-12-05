import { expect, test } from '@playwright/test'
import { OWNER, signIn } from './helpers'

test('sign-in form explains what is missing before sending anything', async ({ page }) => {
  await page.goto('/login')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Enter your email address.')).toBeVisible()
  await expect(page.getByText('Enter your password.')).toBeVisible()
  await page.getByLabel('Email address').fill('elena@')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('Enter a valid email address, like name@gmail.com.')).toBeVisible()
})

test('a wrong password shows a clear error', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email address').fill(OWNER.email)
  await page.getByLabel('Password', { exact: true }).fill('not-the-password-1')
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByRole('alert')).toContainText('Incorrect email or password')
})

test('the owner signs in and lands on the dashboard', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('heading', { level: 1, name: OWNER.name.split(' ')[0], exact: true })).toBeVisible()  // first name only
  await expect(page.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
})

test('dashboard numbers open their lists', async ({ page }) => {
  await signIn(page)
  await page.getByRole('link', { name: /Needs review/ }).click()
  await expect(page).toHaveURL(/\/entries\?review=1/)
  await page.goto('/dashboard')
  await page.getByRole('link', { name: /Letters\s*2/ }).click()
  await expect(page).toHaveURL(/kind=letter/)
})
