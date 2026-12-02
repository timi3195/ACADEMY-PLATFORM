const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const User = require("../../models/User");
const OAuthState = require("../../models/OAuthState");
const {
  createOAuthStateDigest,
  safelyCompareOAuthStates
} = require("../../utils/authCode");

const GOOGLE_CALLBACK_PATH = "/api/auth/google/callback";
const OAUTH_STATE_COOKIE_NAME = "oauthState";

const oauthStateStore = {
  store(_req, callback) {
    callback(new Error("OAuth state must be initialized by the authentication route."));
  },
  verify(req, providedState, callback) {
    const cookieState = req.cookies?.[OAUTH_STATE_COOKIE_NAME];
    if (!safelyCompareOAuthStates(cookieState, providedState)) {
      return callback(null, false);
    }

    OAuthState.findOneAndDelete({
      stateDigest: createOAuthStateDigest(providedState),
      expiresAt: { $gt: new Date() }
    }).then(
      (record) => callback(null, Boolean(record)),
      (error) => callback(error)
    );
  }
};

const validateCallbackUrl = (value, { production = process.env.NODE_ENV === "production" } = {}) => {
  let callbackUrl;
  try {
    callbackUrl = new URL(value);
  } catch {
    throw new Error("GOOGLE_CALLBACK_URL must be a valid absolute URL.");
  }

  const allowedProtocol = callbackUrl.protocol === "https:" ||
    (!production && callbackUrl.protocol === "http:");
  if (!allowedProtocol || !callbackUrl.hostname ||
      callbackUrl.pathname !== GOOGLE_CALLBACK_PATH ||
      callbackUrl.username || callbackUrl.password ||
      callbackUrl.search || callbackUrl.hash) {
    throw new Error("GOOGLE_CALLBACK_URL must use HTTPS in production and end at /api/auth/google/callback.");
  }

  return callbackUrl.toString();
};

function buildCallbackUrl(req) {
  const configuredUrl = process.env.GOOGLE_CALLBACK_URL?.trim();
  if (configuredUrl) {
    return validateCallbackUrl(configuredUrl);
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("GOOGLE_CALLBACK_URL must be explicitly configured in production.");
  }

  const protocol = req?.secure ? "https" : "http";
  const host = req?.headers?.host || "localhost:5000";
  return validateCallbackUrl(`${protocol}://${host}${GOOGLE_CALLBACK_PATH}`, { production: false });
}

passport.buildCallbackUrl = buildCallbackUrl;

const getVerifiedGoogleEmail = (profile) => {
  if (profile?._json?.email_verified !== true) {
    throw new Error("Google account email must be verified.");
  }

  const email = profile?.emails?.find((entry) => typeof entry?.value === "string")
    ?.value.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error("Google did not provide a valid email address.");
  }

  return email;
};

const findOrCreateGoogleUser = async (profile) => {
  const email = getVerifiedGoogleEmail(profile);
  let user = await User.findOne({ email });

  if (!user) {
    user = await User.create({
      name: profile.displayName,
      email,
      googleId: profile.id,
      emailVerified: true
    });
  }

  return user;
};

passport.use(
  new GoogleStrategy(
    {
      clientID: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      callbackURL: process.env.GOOGLE_CALLBACK_URL || '/api/auth/google/callback',
      store: oauthStateStore
    },

    async (accessToken, refreshToken, profile, done) => {
      try {
        done(null, await findOrCreateGoogleUser(profile));
      } catch (err) {
        done(err);
      }
    }
  )
);

passport.getVerifiedGoogleEmail = getVerifiedGoogleEmail;
passport.findOrCreateGoogleUser = findOrCreateGoogleUser;
passport.validateCallbackUrl = validateCallbackUrl;
passport.oauthStateStore = oauthStateStore;

passport.serializeUser((user, done) => {
  done(null, user.id);
});

passport.deserializeUser(async (id, done) => {
  try {
    const User = require("../../models/User");
    const user = await User.findById(id);
    done(null, user);
  } catch (err) {
    done(err, null);
  }
});

console.log("GOOGLE STRATEGY LOADED");

module.exports = passport;