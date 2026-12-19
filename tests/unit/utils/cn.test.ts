import { describe, expect, it } from 'vitest'
import { cn } from '../../../utils/cn'

describe('cn', () => {
  it('combines conditional classes', () => {
    expect(cn('base', false && 'hidden', true && 'visible', { active: true, off: false })).toBe(
      'base visible active'
    )
  })

  it('merges conflicting Tailwind utility classes keeping the last one', () => {
    expect(cn('px-2 py-1 text-sm', 'px-6 text-lg')).toBe('py-1 px-6 text-lg')
  })

  it('handles arrays, null, and undefined', () => {
    expect(cn(['a', null], undefined, 'b')).toBe('a b')
  })
})
