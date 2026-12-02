import { describe, expect, it } from 'vitest'
import { normalizeApiBase, resolveApiBase } from './api'
import { buildGoogleAuthUrl } from './googleAuth'

describe('Google authentication URL configuration', () => {
  it('normalizes configured backend URLs and uses the shared OAuth start endpoint', () => {
    const apiBase = resolveApiBase({ VITE_API_BASE: 'https://api.example.test/api/' })
    expect(apiBase).toBe('https://api.example.test')
    expect(buildGoogleAuthUrl(apiBase)).toBe('https://api.example.test/api/auth/google')
  })

  it('supports the documented alternate API URL and development fallback only', () => {
    expect(resolveApiBase({ VITE_API_URL: 'https://api.example.test' })).toBe('https://api.example.test')
    expect(resolveApiBase({ DEV: true })).toBe('http://localhost:5000')
    expect(resolveApiBase({ DEV: false })).toBe('')
    expect(buildGoogleAuthUrl('')).toBe('')
    expect(normalizeApiBase('https://api.example.test///')).toBe('https://api.example.test')
  })
})
