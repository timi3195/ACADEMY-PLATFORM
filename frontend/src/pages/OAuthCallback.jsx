import React, { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../utils/auth'

export default function OAuthCallback() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [error, setError] = useState('')
  const { handleOAuthCallback } = useAuth()
  const started = useRef(false)

  useEffect(() => {
    if (started.current) return
    started.current = true

    const processCallback = async () => {
      const exchangeCode = searchParams.get('code')
      const errorParam = searchParams.get('error')
      window.history.replaceState({}, document.title, window.location.pathname)

      try {
        if (errorParam) {
          throw new Error('Google sign-in was cancelled or could not be completed.')
        }

        if (!exchangeCode) {
          throw new Error('Google sign-in could not be completed. Please try again.')
        }

        await handleOAuthCallback(exchangeCode)
        navigate('/', { replace: true })
      } catch (err) {
        setError(err.message || 'Google sign-in could not be completed. Please try again.')
      }
    }

    processCallback()
  }, [])

  return (
    <div className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center py-12 px-4">
      <div className="w-full max-w-md">
        <div className="bg-white rounded-lg shadow-lg p-8 text-center">
          {error ? (
            <>
              <div className="text-6xl mb-4">❌</div>
              <h2 className="text-2xl font-bold text-gray-900 mb-2">Authentication Failed</h2>
              <p className="text-gray-600 mb-4">{error}</p>
              <Link to="/login" className="auth-button auth-button--primary">
                Return to sign in
              </Link>
            </>
          ) : (
            <>
              <div className="animate-spin text-4xl mb-4 inline-block">⏳</div>
              <h2 className="text-2xl font-bold text-gray-900 mb-2">Completing Sign In</h2>
              <p className="text-gray-600">Please wait while we complete your authentication...</p>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
