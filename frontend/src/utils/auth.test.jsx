// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const apiMocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  apiPut: vi.fn(),
  apiDelete: vi.fn(),
  getAccessToken: vi.fn(),
  setAccessToken: vi.fn()
}))

vi.mock('./api', () => ({
  apiGet: apiMocks.apiGet,
  apiPost: apiMocks.apiPost,
  apiPut: apiMocks.apiPut,
  apiDelete: apiMocks.apiDelete,
  getAccessToken: apiMocks.getAccessToken,
  setAccessToken: apiMocks.setAccessToken,
  API_BASE: 'https://api.example.test'
}))

import { AuthProvider, useAuth } from './auth'

function OAuthSessionConsumer() {
  const { handleOAuthCallback, user } = useAuth()
  return (
    <div>
      <button onClick={() => handleOAuthCallback('single-use-code')}>Complete sign in</button>
      {user && <p>Signed in as {user.email}</p>}
    </div>
  )
}

function EmailChangeConsumer() {
  const { changeUnverifiedEmail } = useAuth()
  return (
    <button onClick={() => changeUnverifiedEmail(
      'old@example.test',
      'current-password',
      'new@example.test'
    )}>
      Change pending email
    </button>
  )
}

describe('AuthProvider OAuth session exchange', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('exchanges the code, stores the access token, fetches the profile, and restores the user', async () => {
    apiMocks.getAccessToken.mockReturnValue(null)
    apiMocks.apiPost.mockResolvedValue({ success: true, accessToken: 'access-token-value' })
    apiMocks.apiGet.mockResolvedValue({ user: { email: 'student@example.test' } })

    render(
      <AuthProvider>
        <OAuthSessionConsumer />
      </AuthProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Complete sign in' }))
    expect(await screen.findByText('Signed in as student@example.test')).toBeTruthy()
    expect(apiMocks.apiPost).toHaveBeenCalledWith('/api/auth/oauth/exchange', {
      code: 'single-use-code'
    })
    expect(apiMocks.setAccessToken).toHaveBeenCalledWith('access-token-value')
    await waitFor(() => expect(apiMocks.apiGet).toHaveBeenCalledWith('/api/auth/me'))
  })

  it('submits pending email changes to the authenticated verification endpoint', async () => {
    apiMocks.getAccessToken.mockReturnValue(null)
    apiMocks.apiPost.mockResolvedValue({ success: true })

    render(
      <AuthProvider>
        <EmailChangeConsumer />
      </AuthProvider>
    )

    fireEvent.click(await screen.findByRole('button', { name: 'Change pending email' }))
    await waitFor(() => expect(apiMocks.apiPost).toHaveBeenCalledWith(
      '/api/auth/change-unverified-email',
      {
        email: 'old@example.test',
        password: 'current-password',
        newEmail: 'new@example.test'
      }
    ))
  })
})
