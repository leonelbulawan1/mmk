import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test('on a phone the dashboard scrolls as one page and nothing spills sideways', async ({ page }) => {
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Recent', exact: true })).toBeVisible()
  const extraX = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  expect(extraX).toBeLessThanOrEqual(0)
  // Every recent item is reachable by scrolling the page, not a small inner box.
  const list = page.getByRole('heading', { name: 'Recent', exact: true }).locator('xpath=ancestor::section[1]').locator('li:visible')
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

// A swipe that starts inside the policy editor, the access table or the record chain must move the page:
// on a phone those boxes grow with their content instead of scrolling inside themselves.
async function swipeFrom(page, y) {
  const cdp = await page.context().newCDPSession(page)
  await page.evaluate(() => scrollTo(0, 0))
  const t = (type, yy) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: 200, y: yy }] })
  await t('touchStart', y)
  for (let yy = y - 10; yy >= y - 300; yy -= 10) { await t('touchMove', yy); await page.waitForTimeout(8) }
  await t('touchEnd')
  await page.waitForTimeout(350)
  return page.evaluate(() => scrollY)
}

for (const [path, ready] of [['/policy', 'Policy source'], ['/policy?view=access', null], ['/settings#vault', null]]) {
  test(`a swipe scrolls the page on ${path}`, async ({ page }) => {
    await signIn(page)
    await page.goto(path)
    if (ready) await expect(page.getByLabel(ready)).toBeVisible()
    await page.waitForTimeout(800)
    for (const y of [400, 650]) expect(await swipeFrom(page, y)).toBeGreaterThan(150)
  })
}

test('on a phone the dashboard shows the newest five and View all opens the list', async ({ page }) => {
  await signIn(page)
  const recent = page.getByRole('heading', { name: 'Recent', exact: true }).locator('xpath=ancestor::section[1]')
  await expect(recent.locator('li:visible')).toHaveCount(5)
  await expect(recent.getByRole('link', { name: 'View all' })).toHaveCount(1)  // only the one below the list
  const [link, last] = [await recent.getByRole('link', { name: 'View all' }).boundingBox(), await recent.locator('li:visible').last().boundingBox()]
  expect(link.y).toBeGreaterThan(last.y)
  await recent.getByRole('link', { name: 'View all' }).click()
  await expect(page).toHaveURL(/\/entries$/)
})

test('on a phone the menu slides in from the right and closes', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Menu' }).click()
  const menu = page.getByRole('dialog', { name: 'Menu' }).locator('#side-menu')
  await expect(menu).toBeVisible()
  await page.waitForTimeout(300)
  const box = await menu.boundingBox()
  const width = page.viewportSize().width
  expect(Math.round(box.x + box.width)).toBe(width)   // against the right edge
  expect(box.x).toBeGreaterThan(width * 0.1)          // not the full width
  await page.getByRole('link', { name: 'Entry' }).click()
  await expect(page).toHaveURL(/\/entries/)
  await expect(menu).toHaveCount(0)                   // closes on navigation
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByRole('button', { name: 'Close menu' }).click()
  await expect(page.getByRole('dialog', { name: 'Menu' })).toHaveCount(0)
})
