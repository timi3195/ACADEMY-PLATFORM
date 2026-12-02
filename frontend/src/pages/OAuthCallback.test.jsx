// @vitest-environment jsdom
import React from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const authMocks = vi.hoisted(() => ({
  handleOAuthCallback: vi.fn()
}))

vi.mock('../utils/auth', () => ({
  useAuth: () => authMocks
}))

import OAuthCallback from './OAuthCallback'

describe('OAuthCallback', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('exchanges the callback code and redirects to the dashboard', async () => {
    authMocks.handleOAuthCallback.mockResolvedValue({ _id: 'user-id' })
    render(
      <MemoryRouter initialEntries={['/auth/callback?code=single-use-code']}>
        <Routes>
          <Route path="/auth/callback" element={<OAuthCallback />} />
          <Route path="/" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    )

    await waitFor(() => expect(authMocks.handleOAuthCallback).toHaveBeenCalledWith('single-use-code'))
    expect(await screen.findByText('Dashboard')).toBeTruthy()
  })

  it('shows a useful error when the exchange fails', async () => {
    authMocks.handleOAuthCallback.mockRejectedValueOnce(
      new Error('Google sign-in has expired or was already used. Please try again.')
    )
    render(
      <MemoryRouter initialEntries={['/auth/callback?code=expired-code']}>
        <Routes>
          <Route path="/auth/callback" element={<OAuthCallback />} />
        </Routes>
      </MemoryRouter>
    )

    expect(await screen.findByRole('heading', { name: 'Authentication Failed' })).toBeTruthy()
    expect(screen.getByText(/expired or was already used/i)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Return to sign in' })).toBeTruthy()
  })
})
