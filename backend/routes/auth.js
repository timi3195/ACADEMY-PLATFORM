const express = require("express");
const passport = require("passport");
const User = require("../models/User");
const OAuthState = require("../models/OAuthState");
const Department = require("../models/Department");
const protect = require("../config/middleware/authMiddleware");
const {
  generateTokenPair,
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken
} = require("../utils/token");
const { sendVerificationEmail, sendPasswordResetEmail } = require("../utils/email");
const { logger } = require("../utils/logger");
const createRateLimiter = require("../utils/rateLimit");
const { sanitizeUserForResponse } = require("../utils/userSerializer");
const {
  EMAIL_VERIFICATION_CODE_TTL_MS,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_MS,
  EMAIL_VERIFICATION_MAX_ATTEMPTS,
  EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS,
  EMAIL_CHANGE_PASSWORD_WINDOW_MS,
  OAUTH_STATE_TTL_MS,
  generateEmailVerificationCode,
  createEmailVerificationCodeDigest,
  createOAuthExchangeCodeDigest,
  generateOAuthState,
  createOAuthStateDigest,
  safelyCompareOAuthStates,
  safelyCompareDigests,
  normalizeEmail
} = require("../utils/authCode");

const router = express.Router();
const RESEND_COOLDOWN_SECONDS = Math.ceil(EMAIL_VERIFICATION_RESEND_COOLDOWN_MS / 1000);
const RESEND_MIN_RESPONSE_TIME_MS = 250;
const OAUTH_STATE_COOKIE_NAME = "oauthState";
const OAUTH_STATE_COOKIE_PATH = "/api/auth/google";
const getSafeErrorCode = (error) =>
  /^[A-Za-z0-9_-]{1,40}$/.test(String(error?.code || ""))
    ? error.code
    : "request_error";

const logAuthFailure = (event, error, req) => {
  logger.error(event, {
    requestId: req?.id,
    code: getSafeErrorCode(error)
  });
};

// ==================== UTILITY FUNCTIONS ====================

const getCookieBaseOptions = (extra = {}) => {
  const isProduction = process.env.NODE_ENV === "production";

  return {
    httpOnly: true,
    path: "/",
    sameSite: isProduction ? "none" : "lax",
    secure: isProduction,
    ...extra
  };
};

const getRefreshTokenCookieOptions = () => getCookieBaseOptions({
  maxAge: 30 * 24 * 60 * 60 * 1000
});

const getAccessTokenCookieOptions = () => getCookieBaseOptions({
  maxAge: 15 * 60 * 1000
});

const getOAuthStateCookieOptions = () => ({
  httpOnly: true,
  path: OAUTH_STATE_COOKIE_PATH,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production"
});

const clearOAuthStateCookie = (res) => {
  res.clearCookie(OAUTH_STATE_COOKIE_NAME, getOAuthStateCookieOptions());
};

/**
 * Set secure HTTP-only cookie for refresh token
 */
const setRefreshTokenCookie = (res, refreshToken) => {
  res.cookie("refreshToken", refreshToken, getRefreshTokenCookieOptions());
};

/**
 * Set secure HTTP-only cookie for access token (optional, can also use Bearer)
 */
const setAccessTokenCookie = (res, accessToken) => {
  res.cookie("accessToken", accessToken, getAccessTokenCookieOptions());
};

/**
 * Clear auth cookies
 */
const clearAuthCookies = (res) => {
  res.clearCookie("refreshToken", { path: "/" });
  res.clearCookie("accessToken", { path: "/" });
};

const getFrontendUrl = () => {
  const configuredUrl = process.env.FRONTEND_URL?.trim();
  const isProduction = process.env.NODE_ENV === "production";
  if (!configuredUrl) {
    if (isProduction) {
      throw new Error("FRONTEND_URL must be configured for OAuth redirects.");
    }
    return "http://localhost:5173";
  }

  let frontendUrl;
  try {
    frontendUrl = new URL(configuredUrl);
  } catch {
    throw new Error("FRONTEND_URL must be a valid absolute origin.");
  }

  const hostname = frontendUrl.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const isLocalhost = hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname === "::1" ||
    /^127(?:\.\d{1,3}){3}$/.test(hostname);
  const allowedProtocol = frontendUrl.protocol === "https:" ||
    (!isProduction && frontendUrl.protocol === "http:");
  if (!allowedProtocol || !frontendUrl.hostname || frontendUrl.hostname.includes('*') ||
      frontendUrl.username ||
      frontendUrl.password || frontendUrl.pathname !== "/" || frontendUrl.search ||
      frontendUrl.hash || (isProduction && isLocalhost)) {
    throw new Error(`FRONTEND_URL must be an exact${isProduction ? " HTTPS" : ""} origin.`);
  }

  return frontendUrl.origin;
};

const respondAfterMinimumTime = async (res, responseBody, startedAt) => {
  const remainingMs = RESEND_MIN_RESPONSE_TIME_MS - (Date.now() - startedAt);
  if (remainingMs > 0) {
    await new Promise((resolve) => setTimeout(resolve, remainingMs));
  }

  return res.json(responseBody);
};

/**
 * Dispatch verification email without making its provider latency observable
 * in the public resend response.
 */
const dispatchVerificationEmail = (email, code, name, requestId) => {
  sendVerificationEmail(email, code, name)
    .then((emailResult) => {
      if (!emailResult.success) {
        logger.warn("verification_email_resend_not_accepted", {
          requestId,
          outcome: emailResult.outcome || "provider_error"
        });
      }
    })
    .catch((error) => {
      logger.error("verification_email_resend_failed", {
        requestId,
        code: /^[A-Za-z0-9_-]{1,40}$/.test(String(error?.code || ""))
          ? error.code
          : "request_error"
      });
    });
};

const getVerificationExpiry = (issuedAt) =>
  new Date(issuedAt.getTime() + EMAIL_VERIFICATION_CODE_TTL_MS);

const isValidEmailAddress = (email) =>
  typeof email === "string" &&
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

// ==================== PUBLIC ROUTES ====================

/**
 * POST /api/auth/register
 * Register a new user with email and password
 */
router.post("/register", async (req, res) => {
  try {
    const { name, email, password, confirmPassword, department, yearOfStudy, semester } = req.body;

    // Validation
    if (!name || !email || !password || !department || !yearOfStudy || !semester) {
      return res.status(400).json({
        success: false,
        message: "Please provide name, email, password, department, academic level, and semester"
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match"
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    const { isValidAcademicLevel, normalizeAcademicLevel } = require('../utils/academicLevels');

    // Normalize legacy values (ND/HND) to university levels
    const normalizedYear = normalizeAcademicLevel(yearOfStudy);
    if (!isValidAcademicLevel(normalizedYear)) {
      return res.status(400).json({
        success: false,
        message: "Invalid year of study"
      });
    }
    if (!["First", "Second"].includes(semester)) {
      return res.status(400).json({ success: false, message: "Invalid semester" });
    }
    // Replace incoming value with normalized for saving
    req.body.yearOfStudy = normalizedYear;

    const departmentRecord = await Department.findById(department);
    if (!departmentRecord) {
      return res.status(400).json({
        success: false,
        message: "Selected department is not valid"
      });
    }

    // Check if user already exists
    const existingUser = await User.findOne({ email: email.toLowerCase() });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: "Email already registered. Please login or use a different email."
      });
    }

    // Create new user
    const user = new User({
      name,
      email: email.toLowerCase(),
      password,
      authProvider: "email",
      department: departmentRecord._id,
      yearOfStudy: normalizedYear,
      semester
    });

    let verificationCode = null;
    if (process.env.NODE_ENV === "development") {
      user.emailVerified = true;
    } else {
      verificationCode = user.generateEmailVerificationCode();
    }

    await user.save();

    let emailSent = user.emailVerified;
    if (process.env.NODE_ENV !== "development") {
      const emailResult = await sendVerificationEmail(user.email, verificationCode, user.name);
      emailSent = emailResult.success;
      if (!emailSent) {
        logger.warn("verification_email_registration_not_accepted", {
          requestId: req.id,
          outcome: emailResult.outcome || "provider_error"
        });
      }
    }

    return res.status(201).json({
      success: true,
      emailSent,
      ...(user.emailVerified ? {} : {
        verificationExpiresAt: user.emailVerificationExpires.toISOString(),
        resendAfterSeconds: RESEND_COOLDOWN_SECONDS
      }),
      message: user.emailVerified
        ? "Registration successful! Your email is auto-verified in development mode."
        : emailSent
          ? "Registration successful! Please check your email to verify your account."
          : "Your account was created, but the verification email could not be sent. Please use Resend Email to try again.",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        emailVerified: user.emailVerified
      }
    });

  } catch (error) {
    logAuthFailure("registration_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Registration could not be completed. Please try again."
    });
  }
});

/**
 * POST /api/auth/lecturer/register
 * Submit a lecturer application that must be approved by an admin.
 */
router.post("/legacy-disabled/lecturer/register", protect, async (req, res) => {
  try {
    const { specialty, bio, institution, experience } = req.body;

    if (!specialty || !bio || !institution || !experience) {
      return res.status(400).json({
        success: false,
        message: "Please provide specialty, bio, institution, and experience."
      });
    }

    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    if (user.role === "lecturer" && user.lecturerStatus === "approved") {
      return res.status(400).json({
        success: false,
        message: "You are already an approved lecturer."
      });
    }

    if (user.lecturerStatus === "pending") {
      return res.status(400).json({
        success: false,
        message: "Your lecturer application is already pending admin review."
      });
    }

    user.role = "lecturer";
    user.lecturerStatus = "pending";
    user.lecturerProfile = {
      specialty: String(specialty).trim(),
      bio: String(bio).trim(),
      institution: String(institution).trim(),
      experience: String(experience).trim()
    };
    user.lecturerApplication = {
      ...user.lecturerApplication,
      submittedAt: new Date(),
      reviewedAt: null,
      reviewedBy: null,
      rejectionReason: "",
      approvedAt: null,
      approvedBy: null,
      rejectedAt: null,
      rejectedBy: null
    };

    await user.save();

    return res.status(201).json({
      success: true,
      message: "Lecturer application submitted successfully. Your account is pending approval.",
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        lecturerStatus: user.lecturerStatus,
        lecturerProfile: user.lecturerProfile
      }
    });
  } catch (error) {
    logAuthFailure("lecturer_registration_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Lecturer application could not be submitted. Please try again."
    });
  }
});

/**
 * POST /api/auth/login
 * Login with email and password
 */
const rateLimitLogin = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  getKey: (req) => `${req.ip || "unknown"}:${(req.body?.email || "").toLowerCase()}`,
  message: "Too many login attempts. Please try again later."
});

router.post("/login", rateLimitLogin, async (req, res) => {
  try {
    const { email, password, rememberMe } = req.body;

    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || !password) {
      return res.status(400).json({
        success: false,
        message: "Please provide email and password"
      });
    }

    // Find user by email
    const user = await User.findOne({ email: normalizedEmail });

    if (!user || !user.password) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Compare password
    const isPasswordCorrect = await user.comparePassword(password);
    if (!isPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Invalid credentials"
      });
    }

    // Check if email is verified
    if (!user.emailVerified) {
      return res.status(403).json({
        success: false,
        message: "Please verify your email before logging in"
      });
    }

    // Generate tokens
    const { accessToken, refreshToken } = generateTokenPair(user._id, {
      email: user.email,
      role: user.role
    });

    // Save refresh token to user
    user.addRefreshToken(refreshToken);
    user.lastLogin = new Date();
    await user.save();

    // Set cookies
    setRefreshTokenCookie(res, refreshToken);

    // If rememberMe is true, also set access token cookie
    if (rememberMe) {
      setAccessTokenCookie(res, accessToken);
    }

    await user.populate("department", "name code")

    return res.json({
      success: true,
      message: "Login successful",
      accessToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        lecturerStatus: user.lecturerStatus,
        department: user.department,
        yearOfStudy: user.yearOfStudy,
        semester: user.semester,
        coursesEnrolled: user.coursesEnrolled
      }
    });

  } catch (error) {
    logAuthFailure("login_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to log in right now."
    });
  }
});

/**
 * POST /api/auth/verify-email
 * Verify email with token
 */
router.post("/verify-email", async (req, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({
        success: false,
        message: "Verification token is required"
      });
    }

    // Find user with token
    const user = await User.findOne({
      emailVerificationToken: token,
      emailVerificationExpires: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired verification token"
      });
    }

    // Mark email as verified
    user.emailVerified = true;
    user.emailVerificationToken = null;
    user.emailVerificationCodeDigest = null;
    user.emailVerificationAttempts = 0;
    user.emailVerificationLastSentAt = null;
    user.emailVerificationExpires = null;

    await user.save();

    return res.json({
      success: true,
      message: "Email verified successfully. You can now login."
    });

  } catch (error) {
    logAuthFailure("email_verification_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to verify this email right now."
    });
  }
});

const rateLimitVerificationCode = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 30,
  getKey: (req) => req.ip || "unknown",
  message: "Too many verification attempts. Please wait before trying again."
});

router.post("/verify-email-code", rateLimitVerificationCode, async (req, res) => {
  try {
    const email = typeof req.body?.email === "string" ? normalizeEmail(req.body.email) : "";
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    if (!email || !/^\d{6}$/.test(code)) {
      return res.status(400).json({
        success: false,
        message: "Enter the email address and six-digit verification code."
      });
    }

    const user = await User.findOne({ email, emailVerified: false });
    const now = new Date();
    if (!user || !user.emailVerificationCodeDigest || !user.emailVerificationExpires) {
      return res.status(400).json({
        success: false,
        message: "No active verification code was found. Request a new code and try again."
      });
    }

    if (user.emailVerificationExpires <= now) {
      return res.status(400).json({
        success: false,
        message: "This verification code has expired. Request a new code."
      });
    }

    if (user.emailVerificationAttempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
      return res.status(429).json({
        success: false,
        message: "Too many incorrect codes. Request a new code to continue."
      });
    }

    const candidateDigest = createEmailVerificationCodeDigest(email, code);
    if (!safelyCompareDigests(user.emailVerificationCodeDigest, candidateDigest)) {
      const updatedUser = await User.findOneAndUpdate({
        _id: user._id,
        emailVerified: false,
        emailVerificationCodeDigest: user.emailVerificationCodeDigest,
        emailVerificationExpires: { $gt: now },
        emailVerificationAttempts: { $lt: EMAIL_VERIFICATION_MAX_ATTEMPTS }
      }, {
        $inc: { emailVerificationAttempts: 1 }
      }, { new: true });

      if (!updatedUser || updatedUser.emailVerificationAttempts >= EMAIL_VERIFICATION_MAX_ATTEMPTS) {
        return res.status(429).json({
          success: false,
          message: "Too many incorrect codes. Request a new code to continue."
        });
      }

      return res.status(400).json({
        success: false,
        message: "That verification code is incorrect. Check it and try again."
      });
    }

    const verifiedUser = await User.findOneAndUpdate({
      _id: user._id,
      emailVerified: false,
      emailVerificationCodeDigest: user.emailVerificationCodeDigest,
      emailVerificationExpires: { $gt: now },
      emailVerificationAttempts: { $lt: EMAIL_VERIFICATION_MAX_ATTEMPTS }
    }, {
      $set: {
        emailVerified: true,
        emailVerificationToken: null,
        emailVerificationCodeDigest: null,
        emailVerificationExpires: null,
        emailVerificationAttempts: 0,
        emailVerificationLastSentAt: null
      }
    }, { new: true });

    if (!verifiedUser) {
      return res.status(400).json({
        success: false,
        message: "This verification code is invalid, expired, or has already been used."
      });
    }

    return res.json({
      success: true,
      message: "Email verified successfully. You can now login."
    });
  } catch (error) {
    logAuthFailure("email_code_verification_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to verify this email right now."
    });
  }
});

/**
 * POST /api/auth/send-verification-email
 * Resend verification email
 */
const rateLimitVerificationResend = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 5,
  getKey: (req) => req.ip || "unknown",
  message: "Too many resend requests. Please wait before requesting another code."
});

router.post("/send-verification-email", rateLimitVerificationResend, async (req, res) => {
  const requestStartedAt = Date.now();
  let genericResponse;
  let respondWithGenericResponse;
  try {
    const { email } = req.body;

    if (!isValidEmailAddress(email)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid email address."
      });
    }

    const normalizedEmail = normalizeEmail(email);
    const now = new Date();
    const codeExpiresAt = getVerificationExpiry(now);
    genericResponse = {
      success: true,
      message: "If an account needs email verification, a code will be sent shortly.",
      retryAfterSeconds: RESEND_COOLDOWN_SECONDS
    };
    respondWithGenericResponse = () =>
      respondAfterMinimumTime(res, genericResponse, requestStartedAt);
    const user = await User.findOne({ email: normalizedEmail });

    if (!user || user.emailVerified) return respondWithGenericResponse();

    const cooldownCutoff = new Date(now.getTime() - EMAIL_VERIFICATION_RESEND_COOLDOWN_MS);
    const code = generateEmailVerificationCode();
    const updatedUser = await User.findOneAndUpdate({
      _id: user._id,
      emailVerified: false,
      $or: [
        { emailVerificationLastSentAt: null },
        { emailVerificationLastSentAt: { $lte: cooldownCutoff } }
      ]
    }, {
      $set: {
        emailVerificationCodeDigest: createEmailVerificationCodeDigest(normalizedEmail, code),
        emailVerificationToken: null,
        emailVerificationExpires: codeExpiresAt,
        emailVerificationAttempts: 0,
        emailVerificationLastSentAt: now
      }
    }, { new: true });

      if (!updatedUser) return respondWithGenericResponse();

      dispatchVerificationEmail(user.email, code, user.name, req.id);
      return respondWithGenericResponse();
  } catch (error) {
    logger.error("verification_resend_request_failed", {
        requestId: req.id,
        code: /^[A-Za-z0-9_-]{1,40}$/.test(String(error?.code || ""))
          ? error.code
          : "request_error"
    });
      if (respondWithGenericResponse) return respondWithGenericResponse();
    return res.status(500).json({ success: false, message: "Unable to process this request." });
  }
});

router.post("/change-unverified-email", rateLimitVerificationResend, async (req, res) => {
  try {
    const currentEmail = typeof req.body?.email === "string"
      ? normalizeEmail(req.body.email)
      : "";
    const newEmail = typeof req.body?.newEmail === "string"
      ? normalizeEmail(req.body.newEmail)
      : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";

    if (!isValidEmailAddress(currentEmail) || !isValidEmailAddress(newEmail) || !password) {
      return res.status(400).json({
        success: false,
        message: "Enter valid email addresses and your current password."
      });
    }

    const user = await User.findOne({ email: currentEmail });
    if (!user || user.emailVerified || !user.password) {
      return res.status(403).json({
        success: false,
        message: "Unable to change this unverified account email. Check your credentials."
      });
    }

    const now = new Date();
    const attemptWindowCutoff = new Date(now.getTime() - EMAIL_CHANGE_PASSWORD_WINDOW_MS);
    const attemptWindowActive = user.emailChangeAttemptWindowStartedAt &&
      user.emailChangeAttemptWindowStartedAt > attemptWindowCutoff;
    if (attemptWindowActive &&
      user.emailChangeAttempts >= EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS) {
      return res.status(429).json({
        success: false,
        message: "Too many email change attempts. Please wait before trying again."
      });
    }

    if (!(await user.comparePassword(password))) {
      const filter = {
        _id: user._id,
        email: currentEmail,
        password: user.password,
        emailVerified: false,
        emailChangeAttemptWindowStartedAt: user.emailChangeAttemptWindowStartedAt || null,
        ...(attemptWindowActive
          ? { emailChangeAttempts: { $lt: EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS } }
          : {})
      };
      const update = attemptWindowActive
        ? {
          $inc: { emailChangeAttempts: 1 }
        }
        : {
          $set: {
            emailChangeAttempts: 1,
            emailChangeAttemptWindowStartedAt: now
          }
        };
      const updatedUser = await User.findOneAndUpdate(filter, update, { new: true });
      if (!updatedUser ||
          updatedUser.emailChangeAttempts >= EMAIL_CHANGE_PASSWORD_MAX_ATTEMPTS) {
        return res.status(429).json({
          success: false,
          message: "Too many email change attempts. Please wait before trying again."
        });
      }

      return res.status(403).json({
        success: false,
        message: "Unable to change this unverified account email. Check your credentials."
      });
    }

    if (currentEmail === newEmail) {
      return res.status(400).json({
        success: false,
        message: "Enter a different email address."
      });
    }

    const cooldownCutoff = new Date(now.getTime() - EMAIL_VERIFICATION_RESEND_COOLDOWN_MS);
    if (user.emailVerificationLastSentAt &&
      user.emailVerificationLastSentAt > cooldownCutoff) {
      return res.status(429).json({
        success: false,
        message: "Please wait before requesting another verification code.",
        retryAfterSeconds: RESEND_COOLDOWN_SECONDS
      });
    }

    const existingUser = await User.findOne({ email: newEmail });
    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "That email address cannot be used."
      });
    }

    const code = generateEmailVerificationCode();
    const codeExpiresAt = getVerificationExpiry(now);
    let updatedUser;
    try {
    updatedUser = await User.findOneAndUpdate({
      _id: user._id,
      email: currentEmail,
      password: user.password,
      emailVerified: false,
      $or: [
        { emailVerificationLastSentAt: null },
        { emailVerificationLastSentAt: { $lte: cooldownCutoff } }
      ]
    }, {
      $set: {
        email: newEmail,
        emailVerificationToken: null,
        emailVerificationCodeDigest: createEmailVerificationCodeDigest(newEmail, code),
        emailVerificationExpires: codeExpiresAt,
        emailVerificationAttempts: 0,
        emailVerificationLastSentAt: now,
        emailChangeAttempts: 0,
        emailChangeAttemptWindowStartedAt: null
      }
    }, { new: true, runValidators: true });
    } catch (error) {
      if (error?.code === 11000) {
        return res.status(409).json({
          success: false,
          message: "That email address cannot be used."
        });
      }
      throw error;
    }

    if (!updatedUser) {
      return res.status(409).json({
        success: false,
        message: "The account changed while processing this request. Please try again."
      });
    }

    const emailResult = await sendVerificationEmail(newEmail, code, updatedUser.name);
    if (!emailResult.success) {
      logger.warn("verification_email_change_not_accepted", {
        requestId: req.id,
        outcome: emailResult.outcome || "provider_error"
      });
    }

    return res.json({
      success: true,
      email: updatedUser.email,
      emailSent: emailResult.success,
      message: emailResult.success
        ? "Email updated. Check the new address for a verification code."
        : "Email updated, but the code could not be sent. Request another code after the cooldown.",
      verificationExpiresAt: codeExpiresAt.toISOString(),
      retryAfterSeconds: RESEND_COOLDOWN_SECONDS
    });
  } catch (error) {
    logger.error("unverified_email_change_failed", {
      requestId: req.id,
      code: /^[A-Za-z0-9_-]{1,40}$/.test(String(error?.code || "")) ? error.code : "request_error"
    });
    return res.status(500).json({
      success: false,
      message: "Unable to change this email right now."
    });
  }
});

/**
 * POST /api/auth/forgot-password
 * Request password reset
 */
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({
        success: false,
        message: "Email is required"
      });
    }

    const user = await User.findOne({ email: email.toLowerCase() });
    logger.info("password_reset_account_lookup", {
      requestId: req.id,
      outcome: user ? "matched" : "not_found"
    });

    if (!user) {
      // Don't reveal whether email exists (security best practice)
      return res.json({
        success: true,
        message: "If an account with this email exists, a password reset link has been sent."
      });
    }

    // Generate reset token
    const resetToken = user.generatePasswordResetToken();
    await user.save();

    // Keep the public response generic and independent of provider/account state.
    sendPasswordResetEmail(user.email, resetToken, user.name, req.id)
      .then((result) => {
        if (!result.success) {
          logger.warn("password_reset_email_not_accepted", {
            requestId: req.id,
            outcome: result.outcome || "provider_error"
          });
        }
      })
      .catch(() => {
        logger.error("password_reset_email_dispatch_failed", {
          requestId: req.id,
          outcome: "unexpected_error"
        });
      });

    return res.json({
      success: true,
      message: "If an account with this email exists, a password reset link has been sent."
    });

  } catch (error) {
    logger.error("forgot_password_request_failed", {
      requestId: req.id,
      code: /^[A-Za-z0-9_-]{1,40}$/.test(String(error?.code || "")) ? error.code : "request_error"
    });
    return res.status(500).json({
      success: false,
      message: "Unable to process password reset request."
    });
  }
});

/**
 * POST /api/auth/reset-password
 * Reset password with token
 */
router.post("/reset-password", async (req, res) => {
  try {
    const { token, password, confirmPassword } = req.body;

    if (!token || !password) {
      return res.status(400).json({
        success: false,
        message: "Token and password are required"
      });
    }

    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "Passwords do not match"
      });
    }

    if (password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    // Find user with valid reset token
    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: new Date() }
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Invalid or expired reset token"
      });
    }

    // Update password
    user.password = password;
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    
    // Auto-verify email since user proved they have access to it by clicking reset link
    user.emailVerified = true;
    user.emailVerificationToken = null;
    user.emailVerificationCodeDigest = null;
    user.emailVerificationAttempts = 0;
    user.emailVerificationLastSentAt = null;
    user.emailVerificationExpires = null;
    user.emailChangeAttempts = 0;
    user.emailChangeAttemptWindowStartedAt = null;

    await user.save();

    // Clear all refresh tokens (log out all devices)
    user.clearAllRefreshTokens();
    await user.save();

    clearAuthCookies(res);

    return res.json({
      success: true,
      message: "Password reset successful. Please login with your new password."
    });

  } catch (error) {
    logAuthFailure("password_reset_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to reset the password right now."
    });
  }
});

/**
 * POST /api/auth/refresh
 * Refresh access token using refresh token
 */
router.post("/refresh", async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
      return res.status(401).json({
        success: false,
        message: "Refresh token not found"
      });
    }

    // Verify refresh token
    const decoded = verifyRefreshToken(refreshToken);
    if (!decoded) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        message: "Invalid or expired refresh token"
      });
    }

    // Find user and check if token exists
    const user = await User.findById(decoded.id);
    if (!user || !user.hasRefreshToken(refreshToken)) {
      clearAuthCookies(res);
      return res.status(401).json({
        success: false,
        message: "Refresh token not found or invalid"
      });
    }

    await user.populate("department", "name code")

    // Generate new access token
    const newAccessToken = generateAccessToken(user._id, {
      email: user.email,
      role: user.role
    });

    return res.json({
      success: true,
      accessToken: newAccessToken,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        department: user.department,
        yearOfStudy: user.yearOfStudy,
        semester: user.semester,
        coursesEnrolled: user.coursesEnrolled
      }
    });

  } catch (error) {
    logAuthFailure("refresh_token_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to refresh the session right now."
    });
  }
});

// ==================== PROTECTED ROUTES ====================

/**
 * GET /api/auth/me
 * Get current user profile
 */
router.get("/me", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .populate("department", "name code")
      .select("-password -refreshTokens -emailVerificationToken -emailVerificationCodeDigest -emailVerificationAttempts -emailVerificationLastSentAt -emailVerificationExpires -emailChangeAttempts -emailChangeAttemptWindowStartedAt -oauthExchangeCodeDigest -oauthExchangeCodeExpiresAt -resetPasswordToken -resetPasswordExpires -plan -subscriptionType -subscriptionSemester -subscriptionExpiresAt -paystackPayment -marketplaceSuspended");

    if (!user) {
      return res.status(404).json({
        success: false,
        message: "User not found"
      });
    }

    return res.json({
      success: true,
      user: sanitizeUserForResponse(user)
    });

  } catch (error) {
    logAuthFailure("get_current_user_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to load the user profile right now."
    });
  }
});

/**
 * POST /api/auth/logout
 * Logout user (single device)
 */
router.post("/logout", protect, async (req, res) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    // Remove refresh token from user
    const user = await User.findById(req.user.id);
    if (user && refreshToken) {
      user.removeRefreshToken(refreshToken);
      await user.save();
    }

    clearAuthCookies(res);

    return res.json({
      success: true,
      message: "Logged out successfully"
    });

  } catch (error) {
    logAuthFailure("logout_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to log out right now."
    });
  }
});

/**
 * POST /api/auth/logout-all
 * Logout from all devices
 */
router.post("/logout-all", protect, async (req, res) => {
  try {
    const user = await User.findById(req.user.id);

    // Clear all refresh tokens
    user.clearAllRefreshTokens();
    await user.save();

    clearAuthCookies(res);

    return res.json({
      success: true,
      message: "Logged out from all devices"
    });

  } catch (error) {
    logAuthFailure("logout_all_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to log out of all sessions right now."
    });
  }
}); 

/**
 * POST /api/auth/change-password
 * Change password for logged-in user
 */
router.post("/change-password", protect, async (req, res) => {
  try {
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current password and new password are required"
      });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: "New passwords do not match"
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters"
      });
    }

    const user = await User.findById(req.user.id);

    if (!user.password) {
      return res.status(400).json({
        success: false,
        message: "This account uses Google OAuth. Password change not available."
      });
    }

    // Verify current password
    const isCurrentPasswordCorrect = await user.comparePassword(currentPassword);
    if (!isCurrentPasswordCorrect) {
      return res.status(401).json({
        success: false,
        message: "Current password is incorrect"
      });
    }

    // Update password
    user.password = newPassword;
    await user.save();

    return res.json({
      success: true,
      message: "Password changed successfully"
    });

  } catch (error) {
    logAuthFailure("change_password_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to change the password right now."
    });
  }
});

// ==================== GOOGLE OAUTH ROUTES ====================

/**
 * GET /api/auth/google
 * Start Google OAuth flow
 */
router.get(
  "/google",
  async (req, res, next) => {
    try {
      const callbackURL = passport.buildCallbackUrl(req);
      const state = generateOAuthState();
      const issuedAt = new Date();

      await OAuthState.create({
        stateDigest: createOAuthStateDigest(state),
        expiresAt: new Date(issuedAt.getTime() + OAUTH_STATE_TTL_MS)
      });

      res.cookie(OAUTH_STATE_COOKIE_NAME, state, {
        ...getOAuthStateCookieOptions(),
        maxAge: OAUTH_STATE_TTL_MS
      });

      return passport.authenticate("google", {
        scope: ["profile", "email"],
        callbackURL,
        state
      })(req, res, next);
    } catch (error) {
      return next(error);
    }
  }
);

/**
 * GET /api/auth/google/callback
 * Google OAuth callback
 */
router.get(
  "/google/callback",
  async (req, res, next) => {
    const cookieState = req.cookies?.[OAUTH_STATE_COOKIE_NAME];
    clearOAuthStateCookie(res);

    let frontendUrl;
    try {
      frontendUrl = getFrontendUrl();
    } catch (error) {
      return next(error);
    }

    const returnedState = typeof req.query?.state === "string" ? req.query.state : "";
    if (!safelyCompareOAuthStates(cookieState, returnedState)) {
      return res.redirect(`${frontendUrl}/login?error=auth_failed`);
    }

    try {
      const pendingState = await OAuthState.findOne({
        stateDigest: createOAuthStateDigest(returnedState),
        expiresAt: { $gt: new Date() }
      });
      if (!pendingState) {
        return res.redirect(`${frontendUrl}/login?error=auth_failed`);
      }

      if (typeof req.query?.error === "string" ||
          typeof req.query?.code !== "string" || !req.query.code) {
        await OAuthState.findOneAndDelete({
          stateDigest: createOAuthStateDigest(returnedState),
          expiresAt: { $gt: new Date() }
        });
        return res.redirect(`${frontendUrl}/login?error=auth_failed`);
      }

      const callbackURL = passport.buildCallbackUrl(req);
      return passport.authenticate("google", {
        session: false,
        callbackURL,
        failureRedirect: `${frontendUrl}/login?error=auth_failed`
      })(req, res, next);
    } catch (error) {
      return next(error);
    }
  },
  async (req, res) => {
    try {
      // User already created/found by Passport strategy
      const user = req.user;

      if (!user) {
        throw new Error("User not found after authentication");
      }

      const frontendUrl = getFrontendUrl();
      const exchangeCode = user.generateOAuthExchangeCode();
      user.emailVerified = true; // Google verified emails are already verified
      await user.save();

      res.redirect(`${frontendUrl}/auth/callback?code=${encodeURIComponent(exchangeCode)}`);

    } catch (error) {
      logAuthFailure("google_oauth_callback_failed", error, req);
      try {
        res.redirect(`${getFrontendUrl()}/login?error=auth_failed`);
      } catch {
        res.status(500).json({ success: false, message: "Google sign-in could not be completed." });
      }
    }
  }
);

const rateLimitOAuthExchange = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 20,
  getKey: (req) => req.ip || "unknown",
  message: "Too many sign-in attempts. Please try again later."
});

router.post("/oauth/exchange", rateLimitOAuthExchange, async (req, res) => {
  try {
    const code = typeof req.body?.code === "string" ? req.body.code : "";
    if (!/^[a-f0-9]{64}$/i.test(code)) {
      return res.status(400).json({
        success: false,
        message: "Google sign-in has expired or is invalid. Please try again."
      });
    }

    const candidateUser = await User.findOne({
      oauthExchangeCodeDigest: createOAuthExchangeCodeDigest(code),
      oauthExchangeCodeExpiresAt: { $gt: new Date() }
    });

    if (!candidateUser) {
      return res.status(400).json({
        success: false,
        message: "Google sign-in has expired or was already used. Please try again."
      });
    }

    const now = new Date();
    const refreshToken = generateRefreshToken(candidateUser._id);
    const user = await User.findOneAndUpdate({
      _id: candidateUser._id,
      oauthExchangeCodeDigest: createOAuthExchangeCodeDigest(code),
      oauthExchangeCodeExpiresAt: { $gt: now }
    }, {
      $set: {
        oauthExchangeCodeDigest: null,
        oauthExchangeCodeExpiresAt: null,
        lastLogin: now,
        emailVerified: true
      },
      $push: {
        refreshTokens: {
          $each: [{ token: refreshToken, createdAt: now }],
          $slice: -5
        }
      }
    }, { new: true });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "Google sign-in has expired or was already used. Please try again."
      });
    }

    const accessToken = generateAccessToken(user._id, {
      email: user.email,
      role: user.role
    });
    setRefreshTokenCookie(res, refreshToken);

    return res.json({ success: true, accessToken });
  } catch (error) {
    logAuthFailure("google_oauth_exchange_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Google sign-in could not be completed. Please try again."
    });
  }
});

// ==================== HEALTH CHECK ====================

/**
 * GET /api/auth/status
 * Health check for auth service
 */
router.get("/status", (req, res) => {
  res.json({
    success: true,
    message: "Auth service is running",
    timestamp: new Date().toISOString()
  });
});

/**
 * POST /api/auth/test-email
 * Test email sending (Admin/Debug only)
 */
router.post("/test-email", protect, async (req, res) => {
  try {
    // Only allow admins or in development
    if (req.user.role !== 'admin' && process.env.NODE_ENV !== 'development') {
      return res.status(403).json({
        success: false,
        message: 'Only admins can test email'
      });
    }

    const { email } = req.body;
    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Email is required'
      });
    }

    // Send test email
    const result = await sendPasswordResetEmail(email, 'TEST-TOKEN-12345', 'Test User');
    
    return res.json({
      success: result.success,
      message: result.success ? 'Test email sent successfully' : 'Failed to send test email',
      details: {
        messageId: result.messageId,
        skipped: result.skipped,
        error: result.error
      },
      config: {
        smtpConfigured: !!(process.env.SMTP_HOST && process.env.SMTP_USER),
        nodeEnv: process.env.NODE_ENV,
        emailSkipped: process.env.SKIP_EMAIL_IN_DEV === 'true'
      }
    });
  } catch (error) {
    logAuthFailure("test_email_failed", error, req);
    return res.status(500).json({
      success: false,
      message: "Unable to send a test email right now."
    });
  }
});

router.use((error, req, res, next) => {
  logAuthFailure("authentication_route_failed", error, req);
  if (res.headersSent) return next(error);
  return res.status(500).json({
    success: false,
    message: "Authentication request could not be completed."
  });
});

module.exports = router;
module.exports.getRefreshTokenCookieOptions = getRefreshTokenCookieOptions;
