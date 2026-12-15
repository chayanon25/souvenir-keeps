import { describe, expect, it } from 'vitest'
import { toCsv } from '@/web/csv'

describe('toCsv', () => {
  it('starts with a BOM so Excel reads Thai, and quotes commas, quotes and newlines', () => {
    const out = toCsv([['ร้าน', 'ยอด'], ['A, B', 1200], ['say "hi"', -5], ['two\nlines', null]])
    expect(out.startsWith('﻿')).toBe(true)
    expect(out.slice(1).split('\r\n')).toEqual(['ร้าน,ยอด', '"A, B",1200', '"say ""hi""",-5', '"two\nlines",'])
  })
  it('neutralises cells Excel would run as formulas', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1', '@a']]).slice(1)).toBe(`"'=HYPERLINK(""x"")",'+1,'@a`)
  })
})
