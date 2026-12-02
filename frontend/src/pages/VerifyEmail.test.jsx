// @vitest-environment jsdom
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const authMocks = vi.hoisted(() => ({
  verifyEmail: vi.fn(),
  verifyLegacyEmail: vi.fn(),
  resendVerificationEmail: vi.fn(),
  changeUnverifiedEmail: vi.fn()
}))

vi.mock('../utils/auth', () => ({
  useAuth: () => authMocks
}))

import VerifyEmail from './VerifyEmail'

const renderVerification = (state = {}, search = '') => render(
  <MemoryRouter initialEntries={[{ pathname: '/verify-email', search, state }]}>
    <Routes>
      <Route path="/verify-email" element={<VerifyEmail />} />
      <Route path="/login" element={<div>Sign in page</div>} />
      <Route path="/register" element={<div>Registration page</div>} />
    </Routes>
  </MemoryRouter>
)

describe('VerifyEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    authMocks.verifyEmail.mockResolvedValue({ success: true, message: 'Email verified.' })
    authMocks.verifyLegacyEmail.mockResolvedValue({ success: true, message: 'Email verified.' })
    authMocks.resendVerificationEmail.mockResolvedValue({
      success: true,
      message: 'A new verification code has been sent.',
      retryAfterSeconds: 60
    })
    authMocks.changeUnverifiedEmail.mockResolvedValue({
      success: true,
      email: 'new-address@example.test',
      emailSent: true,
      message: 'Email updated. Check the new address for a verification code.',
      retryAfterSeconds: 60,
      verificationExpiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString()
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('submits the entered six-digit code with the account email and displays the expiry countdown', async () => {
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString()
    renderVerification({ email: 'student@example.test', verificationExpiresAt: expiresAt })

    expect(screen.getByRole('heading', { name: 'Verify your email address' })).toBeTruthy()
    expect(screen.getByText('student@example.test')).toBeTruthy()
    expect(screen.getByText('Code expires in 05:00')).toBeTruthy()

    const codeInput = screen.getByLabelText('Six-digit verification code')
    fireEvent.change(codeInput, { target: { value: '00a4219' } })
    expect(codeInput.value).toBe('004219')
    fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }))

    await waitFor(() => expect(authMocks.verifyEmail).toHaveBeenCalledWith(
      'student@example.test',
      '004219'
    ))
    expect(await screen.findByText('Email verified.')).toBeTruthy()
  })

  it('shows a clear invalid-code error and allows requesting a replacement code', async () => {
    authMocks.verifyEmail.mockRejectedValueOnce(new Error('That verification code is incorrect. Check it and try again.'))
    renderVerification({ email: 'student@example.test' })

    fireEvent.change(screen.getByLabelText('Six-digit verification code'), {
      target: { value: '123456' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Verify Email' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/incorrect/i)

    fireEvent.click(screen.getByRole('button', { name: 'Resend code' }))
    await waitFor(() => expect(authMocks.resendVerificationEmail)
      .toHaveBeenCalledWith('student@example.test'))
    expect(await screen.findByText('A new verification code has been sent.')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Resend code in 60s' }).disabled).toBe(true)
    expect(screen.getByText(/^Code expires in 0[45]:\d\d$/)).toBeTruthy()
  })

  it('displays the expired state based on the provided expiry timestamp', () => {
    renderVerification({
      email: 'student@example.test',
      verificationExpiresAt: new Date(Date.now() - 1000).toISOString()
    })
    expect(screen.getByText('This code has expired. Request a new one.')).toBeTruthy()
  })

  it('supports outstanding legacy links and enables code verification after a failed legacy link', async () => {
    authMocks.verifyLegacyEmail.mockRejectedValueOnce(new Error('Invalid or expired verification token'))
    renderVerification({ email: 'student@example.test' }, '?token=old-link-token')

    expect((await screen.findByRole('alert')).textContent).toMatch(/expired/i)
    expect(authMocks.verifyLegacyEmail).toHaveBeenCalledWith('old-link-token')
    expect(screen.getByLabelText('Six-digit verification code').disabled).toBe(false)
  })

  it('changes an unverified address after entering the current password', async () => {
    renderVerification({ email: 'student@example.test' })
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'new-address@example.test' }
    })
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'current-password' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send code to new email' }))

    await waitFor(() => expect(authMocks.changeUnverifiedEmail).toHaveBeenCalledWith(
      'student@example.test',
      'current-password',
      'new-address@example.test'
    ))
    expect(await screen.findByText('new-address@example.test')).toBeTruthy()
    expect(screen.getByLabelText('Six-digit verification code')).toBeTruthy()
  })

  it('shows duplicate-address errors without changing the displayed address', async () => {
    authMocks.changeUnverifiedEmail.mockRejectedValueOnce(
      new Error('That email address cannot be used.')
    )
    renderVerification({ email: 'student@example.test' })
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))
    fireEvent.change(screen.getByLabelText('New email address'), {
      target: { value: 'already-used@example.test' }
    })
    fireEvent.change(screen.getByLabelText('Current password'), {
      target: { value: 'current-password' }
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send code to new email' }))

    expect((await screen.findByRole('alert')).textContent).toMatch(/cannot be used/i)
    expect(screen.getByText('student@example.test')).toBeTruthy()
  })
})
