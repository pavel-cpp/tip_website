import { describe, expect, it } from 'vitest'
import { countFilled } from '../workspace/tableLogic'
import { filledShare } from './logic'

describe('statistics', () => {
  it('never rounds up to a full project', () => {
    expect(filledShare(4998, 4999)).toBe(0.99)
    expect(filledShare(4999, 4999)).toBe(1)
    expect(filledShare(0, 0)).toBe(0)
  })
  it('counts a ticket with a name or a phone as filled', () => {
    expect(
      countFilled([
        { name: 'a', phone: '' },
        { name: '', phone: '1' },
        { name: '', phone: '' },
      ]),
    ).toBe(2)
  })
})
