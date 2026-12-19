import { describe, expect, it } from 'vitest'
import classNames from '../../../utils/classNames'

describe('classNames', () => {
  it('joins truthy class names with spaces', () => {
    expect(classNames('px-4', 'py-2', 'text-sm')).toBe('px-4 py-2 text-sm')
  })

  it('drops empty strings', () => {
    expect(classNames('', 'block', '', 'flex')).toBe('block flex')
  })

  it('returns an empty string when called with no classes', () => {
    expect(classNames()).toBe('')
    expect(classNames('')).toBe('')
  })
})
