import { describe, expect, it } from 'vitest'
import { portableTextToPlainText } from '../../../sanity/lib/queries'

describe('portableTextToPlainText', () => {
  it('returns an empty string for null, undefined, or non-arrays', () => {
    expect(portableTextToPlainText(null)).toBe('')
    expect(portableTextToPlainText(undefined)).toBe('')
    expect(portableTextToPlainText([])).toBe('')
  })

  it('extracts text spans from blocks and code from codeBlock entries', () => {
    const blocks = [
      {
        _type: 'block',
        children: [{ text: 'Hello ' }, { text: 'world' }, {}],
      },
      {
        _type: 'image',
        asset: { _ref: 'img-1' },
      },
      {
        _type: 'codeBlock',
        code: 'const x = 42',
      },
      {
        _type: 'block',
        children: [{ text: '' }],
      },
      {
        _type: 'block',
        children: [{ text: 'Goodbye.' }],
      },
    ]

    expect(portableTextToPlainText(blocks)).toBe('Hello world\n\nconst x = 42\n\nGoodbye.')
  })
})
