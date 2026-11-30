# Authentication Improvements Review

**Review date:** 2026-11-30
**Branch:** `feature/auth-verification-google-fix`
**Base/HEAD:** `cab3c8c81b6ed561d3894337d56a45f19914bdf2`
**Verdict:** NEEDS CORRECTIONS

This was a read-only review of the worktree diff, relevant authentication code, and test sources. No tests were run, and no migrations, production configuration, credentials, or production data were accessed. A separate security-focused pass found no confirmed exploitable vulnerability in the reviewed changes. The observations below include remaining security hardening, operational, and UX issues.

## Findings

| # | Severity | File | Lines | Vulnerability | Confidence |
|---|----------|------|-------|---------------|------------|
| 1 | 🟡 MEDIUM | [passport.js](./backend/config/middleware/passport.js#L29), [auth.js](./backend/routes/auth.js#L1104) | 29-37; 1104-1110 | Google accounts are matched by email and then marked verified without explicitly checking the provider's `email_verified` claim. Validate the claim and handle missing email data before linking/authenticating an account. | 7/10 |
| 2 | 🟡 MEDIUM | [auth.js](./backend/routes/auth.js#L564) | 564-589 | The unauthenticated resend endpoint distinguishes unknown accounts (404), verified accounts (400), and unverified accounts (code-send outcome), enabling email/account enumeration. Use a generic public response while preserving internal delivery behavior. | 9/10 |
| 3 | 🟡 MEDIUM | [rateLimit.js](./backend/utils/rateLimit.js#L1), [README.md](./README.md#L574) | 1-14; 574 | IP limits are process-local and keyed by `req.ip`; they reset on restart and are not shared across instances. With no `trust proxy` configuration, clients behind a reverse proxy may share the proxy IP and exhaust each other's limit. This limitation is documented but requires deployment configuration. | 10/10 |
| 4 | ⚪ LOW | [passport.js](./backend/config/middleware/passport.js#L5) | 5-15 | If `GOOGLE_CALLBACK_URL` is absent, callback URL construction trusts forwarded host/protocol headers. Production documentation requires an explicit callback URL, but the code does not fail closed when it is missing. Require the configured HTTPS callback in production. | 8/10 |
| 5 | ⚪ LOW | [VerifyEmail.jsx](./frontend/src/pages/VerifyEmail.jsx#L166), [auth.js](./backend/routes/auth.js#L155) | 166; 155 | “Change email” navigates to registration, but does not update the existing unverified account's email; registering that same email is rejected as already registered. The control does not actually change the pending account address. | 10/10 |
| 6 | ⚪ LOW | [userSerializer.js](./backend/utils/userSerializer.js#L1) | 1-32 | The shared user serializer removes a denylist of known fields rather than constructing an allowlisted response. Current authentication fields found in the schema are covered, but future secret fields or nested credentials could be exposed unless the denylist is maintained. | 9/10 |

Findings 1, 2, and 4 identify hardening issues in the current flow; they are not claims that an exploit was demonstrated. Finding 3 is an explicitly documented deployment limitation. Finding 5 is a functional gap.

## Requirement review

- **Email verification:** Six-digit codes are generated with `crypto.randomInt`, stored as purpose-bound HMAC digests, and assigned a five-minute server-side expiry. Verification uses a timing-safe digest comparison and atomic account updates to enforce attempt limits and one-time use. Resend uses a persisted account cooldown and replaces the code while clearing the legacy token. Failed delivery leaves the account unverified and allows a later resend.
- **Legacy links:** The legacy token endpoint remains available. Resend invalidates outstanding legacy tokens; a valid legacy verification clears the new verification fields. No old token is reinterpreted as a code.
- **OAuth:** Start and callback use a random state value, digest-backed persistence, a short-lived HttpOnly `SameSite=Lax` cookie, callback state comparison, and one-time state consumption. The exchange code is short-lived, digest-stored, and consumed atomically. The redirect contains the exchange code rather than an access or refresh token. The frontend exchanges it, stores the returned access token through the existing auth mechanism, fetches `/api/auth/me`, and redirects to the dashboard. The refresh token remains an HttpOnly cookie. CORS is credentialed and uses exact configured origins.
- **Admin responses:** User listing, role updates, lecturer approval/rejection, and lecturer applications use sanitization or explicit output construction. No current schema authentication credential was found in those response shapes.
- **Password reset:** The diff leaves reset-token generation, expiry, email content, routes, and public response unchanged. Successful reset additionally clears the new verification digest, attempt count, resend timestamp, legacy verification token, and expiry.
- **Email delivery:** Verification uses the existing Brevo/SendGrid delivery path and sender configuration. The verification template has Academy Platform branding, a six-digit code, five-minute expiry notice, sharing warning, and unsolicited-request guidance. Password-reset email content and delivery path are unchanged.
- **Scope:** All 31 changed/new files are in authentication, email, their tests, or related documentation. No CBT, course, analytics, or student-result files are changed.

## Test gaps and validation status

The prior focused backend run reported 33/33 passing tests and `git diff --check` passed. No tests were run as part of this read-only audit.

Remaining gaps:

- Google tests stub Passport and the state store; they do not exercise Google's actual callback/profile claims, MongoDB atomic operations, or production CORS/cookie behavior.
- No test verifies that unverified or missing Google email claims are rejected before account matching.
- No test asserts the resend endpoint avoids account enumeration.
- Rate-limit tests do not cover multiple app instances, reverse-proxy `req.ip` behavior, or unbounded retention of unique limiter keys.
- Frontend tests exercise code entry, errors, resend, and countdown with mocks, but do not validate responsive rendering at mobile breakpoints or a real API-backed registration/resend flow.
- No deployment test validates the exact Google callback registration, trusted proxy hops, HTTPS cookie behavior, or deployed frontend/API origins.
- The production frontend build and full frontend suite were not run for this review.

## Changed/new files reviewed

- `README.md`
- `backend/models/User.js`
- `backend/models/OAuthState.js`
- `backend/routes/admin.js`
- `backend/routes/auth.js`
- `backend/routes/users.js`
- `backend/services/adminService.js`
- `backend/utils/authCode.js`
- `backend/utils/email.js`
- `backend/utils/logger.js`
- `backend/utils/userSerializer.js`
- `backend/tests/adminLecturerList.test.js`
- `backend/tests/adminUserSanitization.test.js`
- `backend/tests/authCode.test.js`
- `backend/tests/authVerificationRoutes.test.js`
- `backend/tests/emailDelivery.test.js`
- `backend/tests/googleOAuth.test.js`
- `backend/tests/logger.test.js`
- `frontend/src/App.test.jsx`
- `frontend/src/pages/Login.jsx`
- `frontend/src/pages/OAuthCallback.jsx`
- `frontend/src/pages/OAuthCallback.test.jsx`
- `frontend/src/pages/Register.jsx`
- `frontend/src/pages/VerifyEmail.jsx`
- `frontend/src/pages/VerifyEmail.css`
- `frontend/src/pages/VerifyEmail.test.jsx`
- `frontend/src/utils/api.js`
- `frontend/src/utils/auth.jsx`
- `frontend/src/utils/auth.test.jsx`
- `frontend/src/utils/googleAuth.js`
- `frontend/src/utils/googleAuth.test.js`

## Recommended next steps

1. Validate Google's verified-email claim before matching or marking an account verified.
2. Make resend responses non-enumerating.
3. Require an explicit production OAuth callback URL and configure trusted proxy hops for the deployed topology.
4. Decide whether pending-account email changes are supported; implement an actual update flow or change the label.
5. Add integration tests for MongoDB atomic consumption and deployed cookie/CORS behavior, plus mobile viewport coverage where feasible.
