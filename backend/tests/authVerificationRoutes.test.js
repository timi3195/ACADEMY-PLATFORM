const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const axios = require("axios");

process.env.GOOGLE_CLIENT_ID = "verification-test-client";
process.env.GOOGLE_CLIENT_SECRET = "verification-test-secret";
process.env.JWT_SECRET = "email-verification-route-test-secret";

const User = require("../models/User");
const authRouter = require("../routes/auth");
const { createEmailVerificationCodeDigest } = require("../utils/authCode");
const { generateAccessToken } = require("../utils/token");

const buildApp = () => {
  const app = express();
  app.set("trust proxy", true);
  app.use(express.json());
  app.use("/api/auth", authRouter);
  return app;
};

const createUser = (overrides = {}) => ({
  _id: "507f1f77bcf86cd799439011",
  email: "student@example.test",
  name: "Test Student",
  emailVerified: false,
  emailVerificationCodeDigest: createEmailVerificationCodeDigest("student@example.test", "004219"),
  emailVerificationToken: null,
  emailVerificationExpires: new Date(Date.now() + 5 * 60 * 1000),
  emailVerificationAttempts: 0,
  emailVerificationLastSentAt: new Date(Date.now() - 61 * 1000),
  password: "test-password-hash",
  async comparePassword(password) { return password === "correct-password"; },
  async save() { return this; },
  ...overrides
});

const withUserMocks = async (user, run, options = {}) => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const originalAxiosPost = axios.post;
  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    EMAIL_FROM: process.env.EMAIL_FROM,
    BREVO_API_KEY: process.env.BREVO_API_KEY,
    FRONTEND_URL: process.env.FRONTEND_URL
  };
  let emailHtml = "";

  User.findOne = async (filter) => {
    if (filter.email && filter.email !== user.email) return null;
    if (filter.emailVerified === false && user.emailVerified) return null;
    if (filter.emailVerificationToken && filter.emailVerificationToken !== user.emailVerificationToken) return null;
    if (filter.resetPasswordToken && filter.resetPasswordToken !== user.resetPasswordToken) return null;
    if (filter.resetPasswordExpires?.$gt &&
        user.resetPasswordExpires <= filter.resetPasswordExpires.$gt) return null;
    return user;
  };

  User.findOneAndUpdate = async (filter, update) => {
    if (String(filter._id || "") !== String(user._id || "")) return null;
    if (filter.email && filter.email !== user.email) return null;
    if (filter.password && filter.password !== user.password) return null;
    if (filter.emailVerified === false && user.emailVerified) return null;
    if (filter.emailVerificationCodeDigest &&
        filter.emailVerificationCodeDigest !== user.emailVerificationCodeDigest) return null;
    if (filter.emailVerificationExpires?.$gt &&
        user.emailVerificationExpires <= filter.emailVerificationExpires.$gt) return null;
    if (filter.emailVerificationAttempts?.$lt !== undefined &&
        user.emailVerificationAttempts >= filter.emailVerificationAttempts.$lt) return null;
    if (filter.emailChangeAttemptWindowStartedAt !== undefined &&
        (user.emailChangeAttemptWindowStartedAt || null) !== filter.emailChangeAttemptWindowStartedAt) {
      return null;
    }
    if (filter.emailChangeAttempts?.$lt !== undefined &&
        user.emailChangeAttempts >= filter.emailChangeAttempts.$lt) return null;
    if (filter.$or && !filter.$or.some((condition) => {
      if (condition.emailVerificationLastSentAt === null) {
        return user.emailVerificationLastSentAt == null;
      }
      return user.emailVerificationLastSentAt <= condition.emailVerificationLastSentAt?.$lte;
    })) return null;

    if (update.$inc) {
      for (const [field, amount] of Object.entries(update.$inc)) {
        user[field] = (user[field] || 0) + amount;
      }
    }
    if (update.$set) Object.assign(user, update.$set);
    return user;
  };
  axios.post = options.axiosPost || (async (_url, body) => {
    emailHtml = body.htmlContent;
    return { status: 201, data: { messageId: "verification-test-message" } };
  });

  process.env.NODE_ENV = options.nodeEnv || "production";
  process.env.EMAIL_FROM = "noreply@example.test";
  process.env.BREVO_API_KEY = "test-provider-key";
  process.env.FRONTEND_URL = "https://academy.example.test";

  try {
    await run({ getEmailHtml: () => emailHtml });
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
    axios.post = originalAxiosPost;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

test("correct verification code is accepted once and clears all verification credentials", async () => {
  const user = createUser();
  await withUserMocks(user, async () => {
    const app = buildApp();
    const verified = await request(app)
      .post("/api/auth/verify-email-code")
      .send({ email: user.email, code: "004219" });
    assert.equal(verified.status, 200);
    assert.equal(verified.body.success, true);
    assert.equal(user.emailVerified, true);
    assert.equal(user.emailVerificationCodeDigest, null);
    assert.equal(user.emailVerificationToken, null);
    assert.equal(user.emailVerificationExpires, null);

    const reused = await request(app)
      .post("/api/auth/verify-email-code")
      .send({ email: user.email, code: "004219" });
    assert.equal(reused.status, 400);
  });
});

test("incorrect and expired verification codes are rejected with persistent attempt tracking", async () => {
  const user = createUser();
  await withUserMocks(user, async () => {
    const app = buildApp();
    const incorrect = await request(app)
      .post("/api/auth/verify-email-code")
      .send({ email: user.email, code: "004218" });
    assert.equal(incorrect.status, 400);
    assert.equal(user.emailVerificationAttempts, 1);
    assert.match(incorrect.body.message, /incorrect/i);

    user.emailVerificationExpires = new Date(Date.now() - 1000);
    const expired = await request(app)
      .post("/api/auth/verify-email-code")
      .send({ email: user.email, code: "004219" });
    assert.equal(expired.status, 400);
    assert.match(expired.body.message, /expired/i);
  });
});

test("verification attempt limit persists on the account until a new code is issued", async () => {
  const user = createUser({ emailVerificationAttempts: 4 });
  await withUserMocks(user, async () => {
    const response = await request(buildApp())
      .post("/api/auth/verify-email-code")
      .send({ email: user.email, code: "000000" });
    assert.equal(response.status, 429);
    assert.equal(user.emailVerificationAttempts, 5);
  });
});

test("authenticated profile responses omit verification and OAuth credentials", async () => {
  const user = createUser({
    role: "student",
    department: {
      _id: "507f1f77bcf86cd799439012",
      name: "Science",
      code: "SCI",
      password: "department-password",
      token: "department-token"
    },
    matricNumber: "STU-001",
    yearOfStudy: "ND1",
    semester: "First",
    preferences: {
      preferredLearningStyle: "mixed",
      notificationSettings: {
        dailyReminders: true,
        accessToken: "nested-token"
      },
      secret: "unexpected"
    },
    emailChangeAttempts: 4,
    emailChangeAttemptWindowStartedAt: new Date(),
    password: "password-hash",
    refreshTokens: [{ token: "refresh-token" }],
    resetPasswordToken: "reset-token",
    resetPasswordExpires: new Date(),
    emailVerificationCodeDigest: "verification-digest",
    emailVerificationAttempts: 2,
    emailVerificationLastSentAt: new Date(),
    oauthExchangeCodeDigest: "oauth-digest",
    oauthExchangeCodeExpiresAt: new Date(Date.now() + 60 * 1000)
  });
  const originalFindById = User.findById;
  let selectedFields = "";
  User.findById = () => {
    const query = {
      populate() { return this; },
      select(fields) {
        selectedFields = fields;
        return Promise.resolve(user);
      }
    };
    return query;
  };

  try {
    const token = generateAccessToken(user._id, { email: user.email, role: "student" });
    const response = await request(buildApp())
      .get("/api/auth/me")
      .set("Authorization", `Bearer ${token}`);

    assert.equal(response.status, 200);
    assert.equal(response.body.user.email, user.email);
    assert.equal(response.body.user.name, user.name);
    assert.equal(response.body.user.role, "student");
    assert.equal(response.body.user.department.name, "Science");
    assert.equal(response.body.user.department.password, undefined);
    assert.equal(response.body.user.matricNumber, "STU-001");
    assert.equal(response.body.user.yearOfStudy, "ND1");
    assert.equal(response.body.user.semester, "First");
    assert.deepEqual(response.body.user.preferences, {
      preferredLearningStyle: "mixed",
      notificationSettings: { dailyReminders: true }
    });
    assert.equal(response.body.user.emailVerificationCodeDigest, undefined);
    assert.equal(response.body.user.emailVerificationAttempts, undefined);
    assert.equal(response.body.user.emailVerificationLastSentAt, undefined);
    assert.equal(response.body.user.emailVerificationToken, undefined);
    assert.equal(response.body.user.emailVerificationExpires, undefined);
    assert.equal(response.body.user.emailChangeAttempts, undefined);
    assert.equal(response.body.user.emailChangeAttemptWindowStartedAt, undefined);
    assert.equal(response.body.user.password, undefined);
    assert.equal(response.body.user.refreshTokens, undefined);
    assert.equal(response.body.user.resetPasswordToken, undefined);
    assert.equal(response.body.user.resetPasswordExpires, undefined);
    assert.equal(response.body.user.oauthExchangeCodeDigest, undefined);
    assert.equal(response.body.user.oauthExchangeCodeExpiresAt, undefined);
    assert.match(selectedFields, /-emailChangeAttempts/);
    assert.match(selectedFields, /-emailChangeAttemptWindowStartedAt/);
  } finally {
    User.findById = originalFindById;
  }
});

test("resend issues a code, invalidates the legacy token, and does not return the code", async () => {
  const user = createUser({
    emailVerificationToken: "legacy-token",
    emailVerificationCodeDigest: createEmailVerificationCodeDigest("student@example.test", "oldcode"),
    emailVerificationLastSentAt: new Date(Date.now() - 61 * 1000)
  });
  await withUserMocks(user, async ({ getEmailHtml }) => {
    const response = await request(buildApp())
      .post("/api/auth/send-verification-email")
      .send({ email: user.email });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.code, undefined);
    assert.equal(response.body.retryAfterSeconds, 60);
    assert.equal(user.emailVerificationToken, null);
    assert.equal(user.emailVerificationAttempts, 0);
    assert.match(getEmailHtml(), /\b\d{6}\b/);
    assert.match(getEmailHtml(), /expires in five minutes/i);
    assert.match(getEmailHtml(), /never share/i);
  });
});

test("resend cooldown is enforced without changing the public response", async () => {
  const user = createUser({ emailVerificationLastSentAt: new Date() });
  await withUserMocks(user, async () => {
    const response = await request(buildApp())
      .post("/api/auth/send-verification-email")
      .send({ email: user.email });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.match(response.body.message, /if an account needs email verification/i);
    assert.equal(user.emailVerificationCodeDigest, createEmailVerificationCodeDigest(
      user.email,
      "004219"
    ));
  });
});

test("legacy verification links remain accepted until their original expiry", async () => {
  const user = createUser({
    emailVerificationToken: "outstanding-legacy-token",
    emailVerificationExpires: new Date(Date.now() + 60 * 60 * 1000)
  });
  await withUserMocks(user, async () => {
    const response = await request(buildApp())
      .post("/api/auth/verify-email")
      .send({ token: "outstanding-legacy-token" });
    assert.equal(response.status, 200);
    assert.equal(user.emailVerified, true);
  });
});

test("password reset preserves its response and clears verification-only state", async () => {
  const user = createUser({
    emailVerified: false,
    emailVerificationCodeDigest: "stale-verification-digest",
    emailVerificationAttempts: 3,
    emailVerificationLastSentAt: new Date(),
    emailVerificationToken: "legacy-verification-token",
    emailVerificationExpires: new Date(Date.now() + 5 * 60 * 1000),
    emailChangeAttempts: 4,
    emailChangeAttemptWindowStartedAt: new Date(),
    resetPasswordToken: "valid-reset-token",
    resetPasswordExpires: new Date(Date.now() + 60 * 60 * 1000),
    refreshTokens: [{ token: "existing-refresh-token" }],
    clearAllRefreshTokens() { this.refreshTokens = []; }
  });

  await withUserMocks(user, async () => {
    const response = await request(buildApp())
      .post("/api/auth/reset-password")
      .send({
        token: "valid-reset-token",
        password: "new-password-123",
        confirmPassword: "new-password-123"
      });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.match(response.body.message, /Password reset successful/i);
    assert.equal(user.emailVerified, true);
    assert.equal(user.password, "new-password-123");
    assert.equal(user.resetPasswordToken, null);
    assert.equal(user.resetPasswordExpires, null);
    assert.equal(user.emailVerificationCodeDigest, null);
    assert.equal(user.emailVerificationAttempts, 0);
    assert.equal(user.emailVerificationLastSentAt, null);
    assert.equal(user.emailVerificationToken, null);
    assert.equal(user.emailVerificationExpires, null);
    assert.equal(user.emailChangeAttempts, 0);
    assert.equal(user.emailChangeAttemptWindowStartedAt, null);
    assert.deepEqual(user.refreshTokens, []);
  });
});

test("resend endpoint applies the existing IP rate-limiting infrastructure", async () => {
  const user = createUser();
  await withUserMocks(user, async () => {
    User.findOne = async () => null;
    const app = buildApp();
    const responses = [];
    for (let index = 0; index < 6; index += 1) {
      responses.push(await request(app)
        .post("/api/auth/send-verification-email")
        .set("x-forwarded-for", "198.51.100.77")
        .send({ email: user.email }));
    }
    assert.ok(responses.slice(0, 5).every((response) => response.status === 200));
    assert.equal(responses[5].status, 429);
  });
});

test("resend responses are identical for unknown, verified, cooldown, and unverified accounts", async () => {
  const cases = [
    { name: "unknown", user: null },
    { name: "verified", user: createUser({ emailVerified: true }) },
    { name: "cooldown", user: createUser({ emailVerificationLastSentAt: new Date() }) },
    { name: "unverified", user: createUser() }
  ];
  const publicResponses = [];

  for (const [index, accountCase] of cases.entries()) {
    await withUserMocks(accountCase.user || createUser(), async () => {
      if (!accountCase.user) User.findOne = async () => null;
      const response = await request(buildApp())
        .post("/api/auth/send-verification-email")
        .set("x-forwarded-for", `198.51.100.${120 + index}`)
        .send({ email: "student@example.test" });

      publicResponses.push({ status: response.status, body: response.body });
    });
  }

  assert.deepEqual(publicResponses.slice(1), Array(3).fill(publicResponses[0]));
  assert.equal(publicResponses[0].status, 200);
  assert.equal(publicResponses[0].body.success, true);
  assert.equal(publicResponses[0].body.verificationExpiresAt, undefined);
  assert.equal(publicResponses[0].body.emailSent, undefined);
});

test("resend responses have a minimum duration and do not wait for provider latency", async () => {
  const user = createUser();
  let releaseProvider;
  let providerFinished = false;
  let markProviderStarted;
  const providerStarted = new Promise((resolve) => {
    markProviderStarted = resolve;
  });
  const pendingProvider = new Promise((resolve) => {
    releaseProvider = resolve;
  });

  await withUserMocks(user, async () => {
    const startedAt = Date.now();
    const response = await request(buildApp())
      .post("/api/auth/send-verification-email")
      .set("x-forwarded-for", "198.51.100.145")
      .send({ email: user.email });
    const elapsedMs = Date.now() - startedAt;

    await providerStarted;
    assert.equal(response.status, 200);
    assert.ok(elapsedMs >= 200, `response completed too early: ${elapsedMs}ms`);
    assert.equal(providerFinished, false);

    releaseProvider({ status: 201, data: { messageId: "verification-test-message" } });
    await new Promise((resolve) => setImmediate(resolve));
  }, {
    axiosPost: () => {
      markProviderStarted();
      return pendingProvider.then((result) => {
        providerFinished = true;
        return result;
      });
    }
  });
});

test("unverified account can change email only after password proof and verify the replacement address", async () => {
  const user = createUser({
    emailVerificationToken: "old-legacy-token",
    emailVerificationCodeDigest: "old-code-digest"
  });
  await withUserMocks(user, async ({ getEmailHtml }) => {
    const response = await request(buildApp())
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.140")
      .send({
        email: user.email,
        password: "correct-password",
        newEmail: "new-address@example.test"
      });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.email, "new-address@example.test");
    assert.equal(response.body.code, undefined);
    assert.equal(user.email, "new-address@example.test");
    assert.equal(user.emailVerified, false);
    assert.equal(user.emailVerificationToken, null);
    assert.notEqual(user.emailVerificationCodeDigest, "old-code-digest");
    assert.ok(user.emailVerificationExpires > new Date());
    assert.match(getEmailHtml(), /\b\d{6}\b/);
  });
});

test("email change rejects invalid and duplicate addresses", async () => {
  const user = createUser();
  await withUserMocks(user, async () => {
    const invalid = await request(buildApp())
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.141")
      .send({
        email: user.email,
        password: "correct-password",
        newEmail: "not-an-email"
      });
    assert.equal(invalid.status, 400);

    const duplicateEmail = "already-used@example.test";
    User.findOne = async ({ email }) => {
      if (email === user.email) return user;
      if (email === duplicateEmail) return createUser({ email: duplicateEmail });
      return null;
    };
    const duplicate = await request(buildApp())
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.142")
      .send({
        email: user.email,
        password: "correct-password",
        newEmail: duplicateEmail
      });
    assert.equal(duplicate.status, 409);
    assert.equal(user.email, "student@example.test");
  });
});

test("email change rejects missing accounts and incorrect passwords", async () => {
  const user = createUser();
  await withUserMocks(user, async () => {
    const response = await request(buildApp())
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.143")
      .send({
        email: user.email,
        password: "wrong-password",
        newEmail: "new-address@example.test"
      });

    assert.equal(response.status, 403);
    assert.equal(user.email, "student@example.test");
    assert.equal(user.emailVerificationCodeDigest, createEmailVerificationCodeDigest(
      user.email,
      "004219"
    ));
  });
});

test("email change password attempts are persistently capped per account", async () => {
  const user = createUser({
    emailChangeAttempts: 4,
    emailChangeAttemptWindowStartedAt: new Date()
  });
  await withUserMocks(user, async () => {
    const app = buildApp();
    const locked = await request(app)
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.144")
      .send({
        email: user.email,
        password: "wrong-password",
        newEmail: "new-address@example.test"
      });

    assert.equal(locked.status, 429);
    assert.equal(user.emailChangeAttempts, 5);

    const repeated = await request(app)
      .post("/api/auth/change-unverified-email")
      .set("x-forwarded-for", "198.51.100.144")
      .send({
        email: user.email,
        password: "correct-password",
        newEmail: "new-address@example.test"
      });
    assert.equal(repeated.status, 429);
    assert.equal(user.email, "student@example.test");
  });
});
