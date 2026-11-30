globalThis.IS_REACT_ACT_ENVIRONMENT = true
import { describe, expect, it } from 'vitest'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { Answer } from './Assistant'

function render(text) {
  const el = document.createElement('div')
  act(() => createRoot(el).render(<Answer text={text} />))
  return el
}

describe('assistant answers', () => {
  it('shows "- " and "* " lines as a list, without the markers', () => {
    const el = render('Here are the letters:\n* Greet [2026-11-22]\n- Greeting [2026-11-30]')
    expect(el.querySelectorAll('li')).toHaveLength(2)
    expect(el.textContent).not.toContain('*')
    expect(el.querySelector('p').textContent).toBe('Here are the letters:')
  })

  it('turns citations into date chips and writes bare dates out', () => {
    const el = render('It opens on 2027-12-12 [2026-11-23].')
    expect(el.textContent).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(el.textContent).toContain('2027')
  })

  it('keeps bold text without the asterisks', () => {
    const el = render('She wrote **Happy Birthday**.')
    expect(el.querySelector('strong').textContent).toBe('Happy Birthday')
  })
})
