const crypto = require("crypto");

const EMAIL_VERIFICATION_CODE_TTL_MS = 5 * 60 * 1000;
const EMAIL_VERIFICATION_RESEND_COOLDOWN_MS = 60 * 1000;
const EMAIL_VERIFICATION_MAX_ATTEMPTS = 5;
const EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS = 5;
const EMAIL_CHANGE_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
const OAUTH_EXCHANGE_CODE_TTL_MS = 60 * 1000;
const OAUTH_STATE_TTL_MS = 5 * 60 * 1000;
const CODE_KEY_SALT = Buffer.from("academy-platform-auth-code-key-v1");

const derivePurposeKey = (purpose) => {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error("JWT_SECRET must be configured for authentication codes.");
  }

  return Buffer.from(crypto.hkdfSync(
    "sha256",
    Buffer.from(secret),
    CODE_KEY_SALT,
    Buffer.from(`academy-platform:${purpose}:v1`),
    32
  ));
};

const createPurposeDigest = (purpose, value) =>
  crypto.createHmac("sha256", derivePurposeKey(purpose)).update(value).digest("hex");

const normalizeEmail = (email) => String(email).trim().toLowerCase();

const formatEmailVerificationCode = (value) => {
  const numericValue = Number(value);
  if (!Number.isInteger(numericValue) || numericValue < 0 || numericValue > 999999) {
    throw new RangeError("Verification code value must be between 0 and 999999.");
  }
  return String(numericValue).padStart(6, "0");
};

const generateEmailVerificationCode = () =>
  formatEmailVerificationCode(crypto.randomInt(0, 1000000));

const createEmailVerificationCodeDigest = (email, code) =>
  createPurposeDigest(
    "email-verification-code",
    `${normalizeEmail(email)}\0${code}`
  );

const createOAuthExchangeCode = () => crypto.randomBytes(32).toString("hex");

const createOAuthExchangeCodeDigest = (code) =>
  createPurposeDigest("oauth-exchange-code", code);

const generateOAuthState = () => crypto.randomBytes(32).toString("hex");

const createOAuthStateDigest = (state) =>
  createPurposeDigest("oauth-state", state);

const safelyCompareOAuthStates = (expectedState, returnedState) => {
  if (typeof expectedState !== "string" || typeof returnedState !== "string" ||
      !/^[a-f0-9]{64}$/.test(expectedState) || !/^[a-f0-9]{64}$/.test(returnedState)) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(expectedState, "hex"),
    Buffer.from(returnedState, "hex")
  );
};

const safelyCompareDigests = (storedDigest, candidateDigest) => {
  if (typeof storedDigest !== "string" || typeof candidateDigest !== "string" ||
      !/^[a-f0-9]{64}$/i.test(storedDigest) ||
      !/^[a-f0-9]{64}$/i.test(candidateDigest)) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(storedDigest, "hex"),
    Buffer.from(candidateDigest, "hex")
  );
};

module.exports = {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  EMAIL_VERIFICATION_MAX_ATTEMPTS,
  EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS,
  EMAIL_CHANGE_PASSWORD_WINDOW_MS,
  OAUTH_EXCHANGE_CODE_TTL_MS,
  OAUTH_STATE_TTL_MS,
  generateEmailVerificationCode,
  formatEmailVerificationCode,
  createEmailVerificationCodeDigest,
  createOAuthExchangeCode,
  createOAuthExchangeCodeDigest,
  generateOAuthState,
  createOAuthStateDigest,
  safelyCompareOAuthStates,
  safelyCompareDigests,
  normalizeEmail
};
