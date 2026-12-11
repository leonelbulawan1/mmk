import { expect, test } from '@playwright/test'
import { signIn } from './helpers'

test.beforeEach(async ({ page }) => { await signIn(page) })

test('the chat bubble opens the assistant, answers, and starts a new chat', async ({ page }) => {
  await expect(page.getByRole('link', { name: 'AI assistant' })).toHaveCount(0)  // no longer in the menu
  await page.getByRole('button', { name: 'Chat with MMK AI' }).click()
  const chat = page.getByRole('region', { name: 'MMK AI' })
  await chat.getByLabel('Preview as').selectOption({ index: 1 })
  await expect(chat.getByTitle('Access permissions')).toContainText(/\d+ (entry|entries) · \d+ letters?/)
  await chat.getByLabel('Question').fill('What did the letters to me say?')
  await chat.getByRole('button', { name: 'Ask' }).click()
  await expect(chat.locator('.fade-in').last()).toContainText(/letter/i)
  await chat.getByRole('button', { name: 'New chat' }).click()
  await expect(chat.getByText('What would you like to remember?')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Chat with MMK AI' }).click()
  await expect(page.getByRole('region', { name: 'MMK AI' }).getByText('What would you like to remember?')).toBeVisible()  // stays new
})

test('the chat stays open across pages and closes with Escape', async ({ page }) => {
  await page.getByRole('button', { name: 'Chat with MMK AI' }).click()
  const chat = page.getByRole('region', { name: 'MMK AI' })
  await chat.getByLabel('Preview as').selectOption({ index: 1 })
  await chat.getByLabel('Question').fill('hello there')
  await page.getByRole('link', { name: 'Entry' }).click()
  await expect(chat.getByLabel('Question')).toHaveValue('hello there')
  await chat.getByLabel('Question').press('Escape')
  await expect(chat).toBeHidden()
  await page.goto('/assistant')  // the old address opens the chat
  await expect(page).toHaveURL(/\/dashboard/)
  await expect(page.getByRole('region', { name: 'MMK AI' })).toBeVisible()
})
