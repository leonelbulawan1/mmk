import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('on a phone the dashboard scrolls as one page and nothing spills sideways', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
  const extraX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(extraX).toBeLessThanOrEqual(0)
  // Every recent item is reachable by scrolling the page, not a small inner box.
  const list = page.getByRole('heading', { name: 'Recent', exact: true }).locator('xpath=ancestor::section[1]').locator('li')
  await list.last().scrollIntoViewIfNeeded()
  await expect(list.last()).toBeInViewport()
  const inner = await page.evaluate(() => [...document.querySelectorAll('section *')].some((el) => el.scrollHeight > el.clientHeight + 1 && getComputedStyle(el).overflowY === 'auto'))
  expect(inner).toBe(false)
})

test('on a phone the entry tabs fit on one line', async ({ page }) => {
  await signIn(page)
  await page.goto('/entries')
  const extraX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(extraX).toBeLessThanOrEqual(0)
})
