import React, { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../utils/auth'
import './VerifyEmail.css'

const formatCountdown = (seconds) => {
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

export default function VerifyEmail() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const legacyToken = searchParams.get('token') || ''
  const initialEmail = location.state?.email || searchParams.get('email') || ''
  const [email, setEmail] = useState(initialEmail)
  const [code, setCode] = useState('')
  const [verificationExpiresAt, setVerificationExpiresAt] = useState(
    location.state?.verificationExpiresAt || ''
  )
  const [secondsLeft, setSecondsLeft] = useState(0)
  const [resendCooldown, setResendCooldown] = useState(
    Number(location.state?.resendAfterSeconds) || 0
  )
  const [loading, setLoading] = useState(Boolean(legacyToken))
  const [legacyLinkPending, setLegacyLinkPending] = useState(Boolean(legacyToken))
  const [resending, setResending] = useState(false)
  const [changingEmail, setChangingEmail] = useState(false)
  const [emailChangeSubmitting, setEmailChangeSubmitting] = useState(false)
  const [newEmail, setNewEmail] = useState('')
  const [emailChangePassword, setEmailChangePassword] = useState('')
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)
  const [notice, setNotice] = useState(
    location.state?.emailSent === false
      ? 'Your account was created, but the verification email could not be sent. You can request a new code.'
      : ''
  )
  const codeInput = useRef(null)
  const legacyVerificationStarted = useRef(false)
  const {
    verifyEmail,
    verifyLegacyEmail,
    resendVerificationEmail,
    changeUnverifiedEmail
  } = useAuth()

  useEffect(() => {
    if (!legacyToken || legacyVerificationStarted.current) return
    legacyVerificationStarted.current = true
    verifyLegacyEmail(legacyToken)
      .then((response) => {
        setSuccess(true)
        setNotice(response.message || 'Your email has been verified.')
        setTimeout(() => navigate('/login', { replace: true }), 2000)
      })
      .catch((verificationError) => {
        setLegacyLinkPending(false)
        setError(verificationError.message || 'This verification link is invalid or expired.')
      })
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    if (!verificationExpiresAt) {
      setSecondsLeft(0)
      return undefined
    }

    const updateCountdown = () => {
      const expiry = new Date(verificationExpiresAt).getTime()
      setSecondsLeft(Number.isFinite(expiry)
        ? Math.max(0, Math.ceil((expiry - Date.now()) / 1000))
        : 0)
    }
    updateCountdown()
    const timer = setInterval(updateCountdown, 1000)
    return () => clearInterval(timer)
  }, [verificationExpiresAt])

  useEffect(() => {
    if (resendCooldown <= 0) return undefined
    const timer = setInterval(() => {
      setResendCooldown((remaining) => Math.max(0, remaining - 1))
    }, 1000)
    return () => clearInterval(timer)
  }, [resendCooldown > 0])

  useEffect(() => {
    if (!legacyToken) codeInput.current?.focus()
  }, [legacyToken])

  const handleCodeChange = (event) => {
    setCode(event.target.value.replace(/\D/g, '').slice(0, 6))
    setError('')
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    setError('')
    if (!email.trim()) {
      setError('Enter the email address you used to register.')
      return
    }
    if (!/^\d{6}$/.test(code)) {
      setError('Enter the six-digit code from your email.')
      return
    }

    setLoading(true)
    try {
      const response = await verifyEmail(email.trim(), code)
      setSuccess(true)
      setNotice(response.message || 'Your email has been verified.')
      setTimeout(() => navigate('/login', { replace: true }), 2000)
    } catch (verificationError) {
      setError(verificationError.message || 'Unable to verify this code. Please try again.')
    } finally {
      setLoading(false)
    }
  }

  const handleResend = async () => {
    setError('')
    setNotice('')
    if (!email.trim()) {
      setError('Enter the email address you used to register.')
      return
    }

    setResending(true)
    try {
      const response = await resendVerificationEmail(email.trim())
      setVerificationExpiresAt(
        response.verificationExpiresAt ||
        new Date(Date.now() + 5 * 60 * 1000).toISOString()
      )
      setResendCooldown(Number(response.retryAfterSeconds) || 60)
      setCode('')
      setNotice(response.message || 'A new verification code has been sent.')
    } catch (resendError) {
      const retryAfterSeconds = Number(resendError.body?.retryAfterSeconds)
      if (retryAfterSeconds > 0) setResendCooldown(retryAfterSeconds)
      if (resendError.body?.verificationExpiresAt) {
        setVerificationExpiresAt(resendError.body.verificationExpiresAt)
      }
      setError(resendError.message || 'The verification code could not be sent. Please try again.')
    } finally {
      setResending(false)
    }
  }

  const handleChangeEmail = async (event) => {
    event.preventDefault()
    setError('')
    if (!newEmail.trim() || !emailChangePassword) {
      setError('Enter your new email address and current password.')
      return
    }

    setEmailChangeSubmitting(true)
    try {
      const response = await changeUnverifiedEmail(
        email.trim(),
        emailChangePassword,
        newEmail.trim()
      )
      setEmail(response.email || newEmail.trim())
      setVerificationExpiresAt(response.verificationExpiresAt || '')
      setResendCooldown(Number(response.retryAfterSeconds) || 60)
      setCode('')
      setNewEmail('')
      setEmailChangePassword('')
      setChangingEmail(false)
      setNotice(response.message || 'Email updated. Check the new address for a verification code.')
    } catch (changeError) {
      setError(changeError.message || 'Unable to change this email. Please try again.')
    } finally {
      setEmailChangeSubmitting(false)
    }
  }

  const cancelEmailChange = () => {
    setChangingEmail(false)
    setNewEmail('')
    setEmailChangePassword('')
    setError('')
  }

  const codeExpired = Boolean(verificationExpiresAt) && secondsLeft === 0

  return (
    <main className="verification-page">
      <section className="verification-card" aria-labelledby="verification-heading">
        <div className="verification-brand" aria-label="Academy Platform">
          <span className="verification-brand__mark" aria-hidden="true">A</span>
          <span>Academy Platform</span>
        </div>

        <div className="verification-heading">
          <span className="verification-icon" aria-hidden="true">✉</span>
          <p className="verification-eyebrow">One quick step</p>
          <h1 id="verification-heading">Verify your email address</h1>
          <p className="verification-intro">
            Enter the six-digit code we sent to your email to activate your account.
          </p>
        </div>

        {email ? (
          <div className="verification-address">
            <span>Code sent to</span>
            <strong>{email}</strong>
            <button
              type="button"
              onClick={() => {
                setChangingEmail(true)
                setError('')
                setNotice('')
              }}
              disabled={loading || resending || emailChangeSubmitting || legacyLinkPending}
            >
              Change email
            </button>
          </div>
        ) : (
          <div className="verification-field">
            <label htmlFor="verification-email">Email address</label>
            <input
              id="verification-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              disabled={loading || resending}
            />
          </div>
        )}

        {notice && (
          <div className={`verification-notice${success ? ' verification-notice--success' : ''}`} role="status">
            {notice}
          </div>
        )}
        {error && <div className="verification-error" role="alert">{error}</div>}

        {changingEmail && !success && (
          <form onSubmit={handleChangeEmail} className="verification-form verification-email-change">
            <div className="verification-field">
              <label htmlFor="new-verification-email">New email address</label>
              <input
                id="new-verification-email"
                name="newEmail"
                type="email"
                autoComplete="email"
                required
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                disabled={emailChangeSubmitting}
              />
            </div>
            <div className="verification-field">
              <label htmlFor="email-change-password">Current password</label>
              <input
                id="email-change-password"
                name="currentPassword"
                type="password"
                autoComplete="current-password"
                required
                value={emailChangePassword}
                onChange={(event) => setEmailChangePassword(event.target.value)}
                disabled={emailChangeSubmitting}
              />
            </div>
            <button
              type="submit"
              className="verification-submit"
              disabled={emailChangeSubmitting || !newEmail.trim() || !emailChangePassword}
            >
              {emailChangeSubmitting ? 'Updating email...' : 'Send code to new email'}
            </button>
            <button
              type="button"
              className="verification-cancel"
              onClick={cancelEmailChange}
              disabled={emailChangeSubmitting}
            >
              Cancel
            </button>
          </form>
        )}

        {!success && !changingEmail && (
          <>
            <form onSubmit={handleSubmit} className="verification-form">
              <div className="verification-field">
                <label htmlFor="verification-code">Six-digit verification code</label>
                <input
                  ref={codeInput}
                  id="verification-code"
                  name="verification-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  value={code}
                  onChange={handleCodeChange}
                  placeholder="000000"
                  aria-describedby="verification-code-help verification-countdown"
                  disabled={loading || resending || legacyLinkPending}
                />
                <p id="verification-code-help" className="verification-help">
                  The code contains six numbers and can only be used once.
                </p>
              </div>

              <div id="verification-countdown" className={`verification-countdown${codeExpired ? ' is-expired' : ''}`} aria-live="polite">
                {verificationExpiresAt
                  ? codeExpired
                    ? 'This code has expired. Request a new one.'
                    : `Code expires in ${formatCountdown(secondsLeft)}`
                  : 'The code is valid for five minutes after it is sent.'}
              </div>

              <button
                type="submit"
                className="verification-submit"
                disabled={loading || resending || code.length !== 6 || !email.trim() || legacyLinkPending}
              >
                {loading ? 'Verifying...' : 'Verify Email'}
              </button>
            </form>

            <div className="verification-resend">
              <p>Did not receive the email? Check your spam folder or request a new code.</p>
              <button
                type="button"
                onClick={handleResend}
                disabled={loading || resending || resendCooldown > 0 || !email.trim()}
              >
                {resending
                  ? 'Sending code...'
                  : resendCooldown > 0
                    ? `Resend code in ${resendCooldown}s`
                    : 'Resend code'}
              </button>
            </div>

            <p className="verification-security">
              Never share your verification code. Academy Platform will never ask you for it.
            </p>
          </>
        )}

        {success && (
          <div className="verification-success">
            <p>You can now sign in to your account.</p>
            <Link to="/login" className="verification-submit">Continue to sign in</Link>
          </div>
        )}

        <footer className="verification-footer">
          <Link to="/login">Back to sign in</Link>
        </footer>
      </section>
    </main>
  )
}
