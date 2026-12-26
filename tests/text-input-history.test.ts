import { describe, expect, it } from 'vitest'
import { canNavigateTextHistory, TextInputHistory, textInputRows } from '../src/client/text-input-history.js'

describe('text input history', () => {
  it('recalls newest first, stops at the oldest, and restores the unsent draft', () => {
    const history = new TextInputHistory()
    expect(history.previous('draft')).toBeUndefined()
    expect(history.next()).toBeUndefined()
    history.record('first')
    history.record('second\nline')
    expect(history.previous('unsent')).toBe('second\nline')
    expect(history.previous('second\nline')).toBe('first')
    expect(history.previous('first')).toBe('first')
    expect(history.next()).toBe('second\nline')
    expect(history.next()).toBe('unsent')
    expect(history.next()).toBeUndefined()
  })

  it('starts a new navigation after editing or sending and skips consecutive duplicates', () => {
    const history = new TextInputHistory()
    history.record('first')
    history.record('second')
    history.record('second')
    history.record('')
    expect(history.previous('')).toBe('second')
    expect(history.previous('second')).toBe('first')
    history.reset()
    expect(history.previous('edited')).toBe('second')
    expect(history.next()).toBe('edited')
    history.record('third')
    expect(history.next()).toBeUndefined()
    expect(history.previous('')).toBe('third')
    expect(history.next()).toBe('')
  })

  it('bounds history to the latest 100 entries', () => {
    const history = new TextInputHistory()
    for (let index = 0; index < 105; index++) history.record(String(index))
    for (let index = 104; index >= 5; index--) expect(history.previous('')).toBe(String(index))
    expect(history.previous('')).toBe('5')
  })

  it('reserves unselected arrows only on the first or last explicit line', () => {
    expect(canNavigateTextHistory('ArrowUp', 'one\ntwo\nthree', 2, 2)).toBe(true)
    expect(canNavigateTextHistory('ArrowUp', 'one\ntwo\nthree', 5, 5)).toBe(false)
    expect(canNavigateTextHistory('ArrowDown', 'one\ntwo\nthree', 5, 5)).toBe(false)
    expect(canNavigateTextHistory('ArrowDown', 'one\ntwo\nthree', 9, 9)).toBe(true)
    expect(canNavigateTextHistory('ArrowUp', 'one', 0, 2)).toBe(false)
    expect(canNavigateTextHistory('ArrowDown', '', 0, 0)).toBe(true)
    expect(canNavigateTextHistory('ArrowLeft', 'one', 0, 0)).toBe(false)
  })

  it('stays one row for long text and grows only for newlines, with a cap', () => {
    expect(textInputRows('')).toBe(1)
    expect(textInputRows('x'.repeat(1000))).toBe(1)
    expect(textInputRows('one\n')).toBe(2)
    expect(textInputRows('one\ntwo\nthree')).toBe(3)
    expect(textInputRows('\n'.repeat(20))).toBe(8)
  })
})
