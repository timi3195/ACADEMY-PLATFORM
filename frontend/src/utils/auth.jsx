import React, { createContext, useContext, useEffect, useState } from 'react'
import { apiGet, apiPost, apiPut, apiDelete, setAccessToken, getAccessToken, API_BASE } from './api'

const AuthContext = createContext()

const emitAuthUpdated = (nextUser) => {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('auth:updated', { detail: { user: nextUser } }))
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)

  // Load user on mount
  useEffect(() => {
    restoreSession()
  }, [])

  /**
   * Restore user session from /api/auth/me
   */
  const restoreSession = async () => {
    try {
      const token = getAccessToken()
      if (token) {
        const res = await apiGet('/api/auth/me')
        if (res && res.user) {
          setUser(res.user)
          emitAuthUpdated(res.user)
          return
        }
      }
    } catch (err) {
      console.log('Session restore failed:', err)
      // Session invalid, clear it
      setAccessToken(null)
    } finally {
      setLoading(false)
    }
  }

  /**
   * Register new user with email and password
   */
  const register = async (name, email, password, confirmPassword, department, yearOfStudy) => {
    const res = await apiPost('/api/auth/register', { 
      name, email, password, confirmPassword, department, yearOfStudy
    })
    return res
  }

  /**
   * Login with email and password
   */
  const login = async (email, password, rememberMe = false) => {
    const res = await apiPost('/api/auth/login', { 
      email, password, rememberMe 
    })
    if (res && res.accessToken) {
      setAccessToken(res.accessToken)
      setUser(res.user)
      emitAuthUpdated(res.user)
      return res.user
    }
    throw new Error(res.message || 'Login failed')
  }

  /**
   * Handle OAuth callback (called after Google redirects)
   */
  const handleOAuthCallback = async (exchangeCode) => {
    if (!exchangeCode) throw new Error('Google sign-in code is missing.')

    const exchange = await apiPost('/api/auth/oauth/exchange', { code: exchangeCode })
    if (!exchange?.accessToken) {
      throw new Error(exchange?.message || 'Google sign-in could not be completed.')
    }

    setAccessToken(exchange.accessToken)
    try {
      const res = await apiGet('/api/auth/me')
      if (res?.user) {
        setUser(res.user)
        emitAuthUpdated(res.user)
        return res.user
      }
    } catch (err) {
      setAccessToken(null)
      throw err
    }

    setAccessToken(null)
    throw new Error('Google sign-in could not be completed.')
  }

  /**
   * Verify email with a six-digit code.
   */
  const verifyEmail = async (email, code) => {
    const res = await apiPost('/api/auth/verify-email-code', { email, code })
    return res
  }

  /**
   * Verify an outstanding legacy email link.
   */
  const verifyLegacyEmail = async (token) => {
    const res = await apiPost('/api/auth/verify-email', { token })
    return res
  }

  /**
   * Resend verification email
   */
  const resendVerificationEmail = async (email) => {
    const res = await apiPost('/api/auth/send-verification-email', { email })
    return res
  }

  const changeUnverifiedEmail = async (email, password, newEmail) => {
    const res = await apiPost('/api/auth/change-unverified-email', {
      email,
      password,
      newEmail
    })
    return res
  }

  /**
   * Request password reset
   */
  const forgotPassword = async (email) => {
    const res = await apiPost('/api/auth/forgot-password', { email })
    return res
  }

  /**
   * Reset password with token
   */
  const resetPassword = async (token, password, confirmPassword) => {
    const res = await apiPost('/api/auth/reset-password', { 
      token, password, confirmPassword 
    })
    return res
  }

  /**
   * Change password (for logged-in users)
   */
  const changePassword = async (currentPassword, newPassword, confirmPassword) => {
    const res = await apiPost('/api/auth/change-password', {
      currentPassword, newPassword, confirmPassword
    })
    return res
  }

  /**
   * Refresh user data
   */
  const refreshUser = async () => {
    const res = await apiGet('/api/auth/me')
    if (res && res.user) {
      setUser(res.user)
      emitAuthUpdated(res.user)
      return res.user
    }
    return null
  }

  /**
   * Update user-editable profile fields.
   */
  const updateProfile = async (updates) => {
    if (!user || !user._id) throw new Error('No user logged in')
    const res = await apiPut(`/api/users/${user._id}`, updates)
    if (res && res.user) {
      setUser(res.user)
      emitAuthUpdated(res.user)
      return res.user
    }
    throw new Error('Profile update failed')
  }

  /**
   * Logout (single device)
   */
  const logout = async () => {
    try {
      await apiPost('/api/auth/logout', {})
    } catch (err) {
      console.error('Logout request failed:', err)
    }
    setAccessToken(null)
    setUser(null)
  }

  /**
   * Logout from all devices
   */
  const logoutAll = async () => {
    try {
      await apiPost('/api/auth/logout-all', {})
    } catch (err) {
      console.error('Logout all request failed:', err)
    }
    setAccessToken(null)
    setUser(null)
  }

  return (
    <AuthContext.Provider value={{ 
      user, 
      loading,
      register,
      login, 
      logout,
      logoutAll,
      handleOAuthCallback,
      verifyEmail,
      verifyLegacyEmail,
      resendVerificationEmail,
      changeUnverifiedEmail,
      forgotPassword,
      resetPassword,
      changePassword,
      updateProfile,
      refreshUser,
      isAuthenticated: !!user,
      API_BASE
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() { return useContext(AuthContext) }
