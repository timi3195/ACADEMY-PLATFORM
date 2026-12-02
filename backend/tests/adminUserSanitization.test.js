const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");

process.env.JWT_SECRET = "admin-user-serialization-test-secret";

const User = require("../models/User");
const adminRouter = require("../routes/admin");
const { sanitizeUserForResponse } = require("../utils/userSerializer");
const { generateAccessToken } = require("../utils/token");

const AUTHENTICATION_FIELDS = [
  "password",
  "googleId",
  "refreshTokens",
  "accessToken",
  "accessTokens",
  "emailVerificationToken",
  "emailVerificationCode",
  "emailVerificationCodeDigest",
  "emailVerificationExpires",
  "emailVerificationAttempts",
  "emailVerificationLastSentAt",
  "emailChangeAttempts",
  "emailChangeAttemptWindowStartedAt",
  "oauthExchangeCode",
  "oauthExchangeCodeDigest",
  "oauthExchangeCodeExpiresAt",
  "resetPasswordToken",
  "resetPasswordDigest",
  "resetPasswordExpires"
];

const createUser = (overrides = {}) => {
  const user = {
    _id: "507f1f77bcf86cd799439011",
    name: "Test Lecturer",
    email: "lecturer@example.test",
    role: "lecturer",
    department: "507f1f77bcf86cd799439012",
    lecturerStatus: "pending",
    lecturerProfile: {
      specialty: "Mathematics",
      bio: "Test profile",
      institution: "Academy",
      experience: "Five years",
      password: "nested-password"
    },
    lecturerApplication: {
      submittedAt: new Date("2026-01-01T00:00:00.000Z"),
      password: "nested-password",
      resetPasswordToken: "nested-reset-token"
    },
    preferences: {
      preferredLearningStyle: "mixed",
      notificationSettings: {
        dailyReminders: true,
        accessToken: "nested-access-token"
      },
      secret: "unexpected-preference"
    },
    password: "password-hash",
    googleId: "google-account-id",
    refreshTokens: [{ token: "refresh-secret" }],
    accessToken: "access-secret",
    emailVerificationToken: "legacy-verification-secret",
    emailVerificationCode: "123456",
    emailVerificationCodeDigest: "verification-digest",
    emailVerificationExpires: new Date(),
    emailVerificationAttempts: 2,
    emailVerificationLastSentAt: new Date(),
    emailChangeAttempts: 3,
    emailChangeAttemptWindowStartedAt: new Date(),
    oauthExchangeCode: "oauth-code",
    oauthExchangeCodeDigest: "oauth-digest",
    oauthExchangeCodeExpiresAt: new Date(),
    resetPasswordToken: "reset-secret",
    resetPasswordDigest: "reset-digest",
    resetPasswordExpires: new Date(),
    futureAuthenticationSecret: "unexpected-secret",
    __v: 1,
    async save() { return this; },
    toObject() {
      const { save, toObject, ...plainUser } = this;
      return { ...plainUser };
    },
    ...overrides
  };
  return user;
};

const buildApp = () => {
  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRouter);
  return app;
};

const withAdminUserMocks = async (mocks, run) => {
  const originals = {
    find: User.find,
    findById: User.findById,
    findByIdAndUpdate: User.findByIdAndUpdate
  };
  Object.assign(User, mocks);

  try {
    await run();
  } finally {
    User.find = originals.find;
    User.findById = originals.findById;
    User.findByIdAndUpdate = originals.findByIdAndUpdate;
  }
};

const assertSafeUser = (user) => {
  assert.equal(user.name, "Test Lecturer");
  assert.equal(user.email, "lecturer@example.test");
  assert.equal(user.department, "507f1f77bcf86cd799439012");
  assert.equal(typeof user.lecturerApplication, "object");
  assert.equal(user.lecturerProfile.specialty, "Mathematics");
  assert.equal(user.lecturerProfile.password, undefined);
  assert.equal(user.lecturerApplication.password, undefined);
  assert.equal(user.lecturerApplication.resetPasswordToken, undefined);
  assert.equal(user.futureAuthenticationSecret, undefined);
  assert.equal(user.preferences.notificationSettings.accessToken, undefined);
  assert.equal(user.preferences.secret, undefined);
  for (const field of AUTHENTICATION_FIELDS) {
    assert.equal(user[field], undefined, `${field} must not appear in admin responses`);
  }
  assert.equal(user.__v, undefined);
};

test("user serializer returns only allowlisted top-level and nested fields", () => {
  const safeUser = sanitizeUserForResponse({
    _id: "507f1f77bcf86cd799439011",
    name: "Test Student",
    email: "student@example.test",
    role: "student",
    department: {
      _id: "department-id",
      name: "Science",
      code: "SCI",
      password: "department-password",
      credentials: { token: "nested-token" }
    },
    coursesEnrolled: [{ _id: "course-id", password: "course-password" }],
    lecturerProfile: { specialty: "Math", oauthToken: "nested-oauth-token" },
    lecturerApplication: {
      submittedAt: new Date("2026-01-01T00:00:00.000Z"),
      reviewedBy: { _id: "reviewer-id", email: "reviewer@example.test", password: "reviewer-password" },
      unknownCredential: "application-secret"
    },
    preferences: {
      preferredLearningStyle: "mixed",
      notificationSettings: { dailyReminders: true, unknownToken: "preference-secret" },
      unknownPreference: "not-allowed"
    },
    accessToken: "top-level-token",
    unknownFutureField: "not-allowed",
    nestedAuth: { refreshToken: "nested-refresh-token" }
  });

  assert.equal(safeUser.email, "student@example.test");
  assert.deepEqual(safeUser.department, {
    _id: "department-id",
    name: "Science",
    code: "SCI"
  });
  assert.deepEqual(safeUser.coursesEnrolled, ["course-id"]);
  assert.deepEqual(safeUser.lecturerProfile, { specialty: "Math" });
  assert.equal(safeUser.lecturerApplication.reviewedBy, "reviewer-id");
  assert.equal(safeUser.lecturerApplication.unknownCredential, undefined);
  assert.deepEqual(safeUser.preferences, {
    preferredLearningStyle: "mixed",
    notificationSettings: { dailyReminders: true }
  });
  assert.equal(safeUser.accessToken, undefined);
  assert.equal(safeUser.unknownFutureField, undefined);
  assert.equal(safeUser.nestedAuth, undefined);
});

const adminToken = () =>
  generateAccessToken("507f1f77bcf86cd799439099", {
    email: "admin@example.test",
    role: "admin"
  });

test("admin user listing omits authentication credentials", async () => {
  const user = createUser();
  await withAdminUserMocks({
    find: () => ({
      populate() { return this; },
      sort() { return this; },
      select: async () => [user]
    })
  }, async () => {
    const response = await request(buildApp())
      .get("/api/admin/users")
      .set("Authorization", `Bearer ${adminToken()}`);

    assert.equal(response.status, 200);
    assertSafeUser(response.body.users[0]);
    assert.equal(response.body.count, 1);
  });
});

test("admin role update response omits authentication credentials", async () => {
  await withAdminUserMocks({
    findByIdAndUpdate: async (_id, update) => createUser(update)
  }, async () => {
    const response = await request(buildApp())
      .put("/api/admin/users/507f1f77bcf86cd799439011/role")
      .set("Authorization", `Bearer ${adminToken()}`)
      .send({ role: "student", department: "507f1f77bcf86cd799439012" });

    assert.equal(response.status, 200);
    assertSafeUser(response.body.user);
    assert.equal(response.body.user.role, "student");
  });
});

test("lecturer approval response omits authentication credentials", async () => {
  await withAdminUserMocks({
    findById: async () => createUser()
  }, async () => {
    const response = await request(buildApp())
      .patch("/api/admin/legacy-disabled/lecturers/507f1f77bcf86cd799439011/approve")
      .set("Authorization", `Bearer ${adminToken()}`);

    assert.equal(response.status, 200);
    assertSafeUser(response.body.user);
    assert.equal(response.body.user.lecturerStatus, "approved");
  });
});

test("lecturer rejection response omits authentication credentials", async () => {
  await withAdminUserMocks({
    findById: async () => createUser()
  }, async () => {
    const response = await request(buildApp())
      .patch("/api/admin/legacy-disabled/lecturers/507f1f77bcf86cd799439011/reject")
      .set("Authorization", `Bearer ${adminToken()}`)
      .send({ reason: "Application incomplete" });

    assert.equal(response.status, 200);
    assertSafeUser(response.body.user);
    assert.equal(response.body.user.lecturerStatus, "rejected");
  });
});
