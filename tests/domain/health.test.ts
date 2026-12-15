import { describe, expect, it } from 'vitest'
import { appName } from '@/domain/health'

describe('appName', () => {
  it('is Souvenir Keeps', () => {
    expect(appName()).toBe('Souvenir Keeps')
  })
})
