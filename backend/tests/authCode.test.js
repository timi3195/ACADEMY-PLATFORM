const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../models/User");
const {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  OAUTH_EXCHANGE_CODE_TTL_MS,
  generateOAuthState,
  generateEmailVerificationCode,
  formatEmailVerificationCode,
  createEmailVerificationCodeDigest,
  createOAuthExchangeCode,
  createOAuthExchangeCodeDigest,
  createOAuthStateDigest,
  safelyCompareOAuthStates,
  safelyCompareDigests
} = require("../utils/authCode");

const originalJwtSecret = process.env.JWT_SECRET;
process.env.JWT_SECRET = "auth-code-test-secret-with-sufficient-entropy";

test("verification codes are six digits and preserve leading zeroes", () => {
  assert.equal(formatEmailVerificationCode(7), "000007");
  assert.equal(formatEmailVerificationCode(0), "000000");
  assert.match(generateEmailVerificationCode(), /^\d{6}$/);
  assert.throws(() => formatEmailVerificationCode(1000000), RangeError);
});

test("verification code digest is keyed, purpose-bound, and not stored as plaintext", () => {
  const code = "004219";
  const digest = createEmailVerificationCodeDigest("STUDENT@example.test", code);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(digest, code);
  assert.notEqual(digest, createEmailVerificationCodeDigest("other@example.test", code));
  assert.notEqual(digest, createOAuthExchangeCodeDigest(code));
  assert.equal(safelyCompareDigests(digest, createEmailVerificationCodeDigest("student@example.test", code)), true);
  assert.equal(safelyCompareDigests(digest, createEmailVerificationCodeDigest("student@example.test", "004218")), false);

  const issuedAt = new Date("2026-01-01T00:00:00.000Z");
  const user = new User({ name: "Student", email: "student@example.test" });
  const generatedCode = user.generateEmailVerificationCode(issuedAt);
  assert.match(generatedCode, /^\d{6}$/);
  assert.equal(user.emailVerificationCodeDigest, createEmailVerificationCodeDigest(user.email, generatedCode));
  assert.equal(user.emailVerificationExpires.getTime(), issuedAt.getTime() + EMAIL_VERIFICATION_CODE_TTL_MS);
  assert.equal(Object.prototype.hasOwnProperty.call(user.toObject(), "emailVerificationCode"), false);
});

test("OAuth exchange codes are random, purpose-bound, and expire after one minute", () => {
  const issuedAt = new Date("2026-01-01T00:00:00.000Z");
  const user = new User({ name: "Student", email: "student@example.test" });
  const code = user.generateOAuthExchangeCode(issuedAt);

  assert.match(code, /^[a-f0-9]{64}$/);
  assert.equal(user.oauthExchangeCodeDigest, createOAuthExchangeCodeDigest(code));
  assert.notEqual(user.oauthExchangeCodeDigest, code);
  assert.equal(user.oauthExchangeCodeExpiresAt.getTime(), issuedAt.getTime() + OAUTH_EXCHANGE_CODE_TTL_MS);
});

test("OAuth state is cryptographically random, digestible, and compared safely", () => {
  const state = generateOAuthState();
  const digest = createOAuthStateDigest(state);

  assert.match(state, /^[a-f0-9]{64}$/);
  assert.match(digest, /^[a-f0-9]{64}$/);
  assert.notEqual(digest, state);
  assert.equal(safelyCompareOAuthStates(state, state), true);
  assert.equal(safelyCompareOAuthStates(state, "0".repeat(64)), false);
  assert.equal(safelyCompareOAuthStates(state, "short"), false);
});

test.after(() => {
  if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = originalJwtSecret;
});
