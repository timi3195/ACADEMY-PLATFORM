const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const request = require('supertest');
const cookieParser = require('cookie-parser');

process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
process.env.JWT_SECRET = 'google-oauth-route-test-secret';
process.env.NODE_ENV = 'test';

const passport = require('../config/middleware/passport');
const User = require('../models/User');
const OAuthState = require('../models/OAuthState');
const authRouter = require('../routes/auth');
const {
  OAUTH_STATE_TTL_MS,
  createOAuthExchangeCodeDigest,
  createOAuthStateDigest
} = require('../utils/authCode');

const buildApp = () => {
  const app = express();
  app.use(cookieParser());
  app.use(express.json());
  app.use('/api/auth', authRouter);
  app.use((_error, _req, res, _next) => res.sendStatus(500));
  return app;
};

const withOAuthStateStore = async (run, { nodeEnv = 'test' } = {}) => {
  const originalCreate = OAuthState.create;
  const originalFindOne = OAuthState.findOne;
  const originalFindOneAndDelete = OAuthState.findOneAndDelete;
  const originalAuthenticate = passport.authenticate;
  const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    FRONTEND_URL: process.env.FRONTEND_URL,
    GOOGLE_CALLBACK_URL: process.env.GOOGLE_CALLBACK_URL
  };
  const states = new Map();

  OAuthState.create = async (record) => {
    states.set(record.stateDigest, { ...record });
    return record;
  };
  OAuthState.findOne = async (filter) => {
    const record = states.get(filter.stateDigest);
    const cutoff = filter.expiresAt?.$gt;
    if (!record || !cutoff || record.expiresAt <= cutoff) return null;
    return record;
  };
  OAuthState.findOneAndDelete = async (filter) => {
    const record = states.get(filter.stateDigest);
    const cutoff = filter.expiresAt?.$gt;
    if (!record || !cutoff || record.expiresAt <= cutoff) return null;
    states.delete(filter.stateDigest);
    return record;
  };
  process.env.NODE_ENV = nodeEnv;
  process.env.FRONTEND_URL = 'https://academy.example.test';
  process.env.GOOGLE_CALLBACK_URL =
    'https://api.example.test/api/auth/google/callback';

  try {
    await run(states);
  } finally {
    OAuthState.create = originalCreate;
    OAuthState.findOne = originalFindOne;
    OAuthState.findOneAndDelete = originalFindOneAndDelete;
    passport.authenticate = originalAuthenticate;
    for (const [key, value] of Object.entries(originalEnvironment)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const withEnvironment = async (updates, run) => {
  const originals = Object.fromEntries(
    Object.keys(updates).map((key) => [key, process.env[key]])
  );
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const createPassportStub = (capture) => (strategy, options) => (req, res, next) => {
  if (req.originalUrl.includes('/google/callback')) {
    capture.callbackOptions = options;
    capture.callbackCalls = (capture.callbackCalls || 0) + 1;
    return passport.oauthStateStore.verify(req, req.query.state, (error, valid) => {
      if (error) return next(error);
      if (!valid) return res.redirect(options.failureRedirect);
      if (capture.failCallback) return res.redirect(options.failureRedirect);
      req.user = capture.user;
      return next();
    });
  }

  capture.startOptions = options;
  return res.redirect(`https://accounts.google.test/oauth?state=${encodeURIComponent(options.state)}`);
};

const startGoogleFlow = async (app, capture) => {
  const response = await request(app).get('/api/auth/google');
  const stateCookie = response.headers['set-cookie']
    ?.find((cookie) => cookie.startsWith('oauthState='));
  assert.ok(stateCookie);

  return {
    response,
    state: capture.startOptions.state,
    cookie: stateCookie.split(';')[0]
  };
};

const createOAuthUser = () => {
  const user = new User({ name: 'Test Student', email: 'student@example.test' });
  user.save = async function saveWithoutDatabase() { return this; };
  return user;
};

const assertStateCookieCleared = (response) => {
  const clearingCookie = response.headers['set-cookie']
    ?.find((cookie) => cookie.startsWith('oauthState=;'));
  assert.ok(clearingCookie);
  assert.match(clearingCookie, /Expires=Thu, 01 Jan 1970 00:00:00 GMT/i);
};

test('buildCallbackUrl uses configured OAuth callback URL when provided', () => {
  process.env.GOOGLE_CALLBACK_URL = 'https://api.example.com/api/auth/google/callback';

  const req = { headers: { host: 'localhost:5000' }, secure: false };
  assert.equal(passport.buildCallbackUrl(req), 'https://api.example.com/api/auth/google/callback');
});

test('buildCallbackUrl derives an absolute URL from the incoming request host', () => {
  delete process.env.GOOGLE_CALLBACK_URL;

  const req = {
    headers: {
      host: 'localhost:5000',
      'x-forwarded-host': 'attacker.example',
      'x-forwarded-proto': 'https'
    },
    secure: false
  };
  assert.equal(passport.buildCallbackUrl(req), 'http://localhost:5000/api/auth/google/callback');
});

test('production OAuth callback requires an explicit configured HTTPS URL', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    GOOGLE_CALLBACK_URL: undefined
  }, async () => {
    assert.throws(
      () => passport.buildCallbackUrl({
        headers: {
          host: 'api.example.test',
          'x-forwarded-host': 'attacker.example',
          'x-forwarded-proto': 'https'
        },
        secure: true
      }),
      /must be explicitly configured/
    );
  });
});

test('production OAuth callback rejects invalid protocol and callback paths', async () => {
  await withEnvironment({ NODE_ENV: 'production' }, async () => {
    for (const callbackUrl of [
      'http://api.example.test/api/auth/google/callback',
      'https://api.example.test/unexpected/callback',
      'https://user:pass@api.example.test/api/auth/google/callback',
      'https://api.example.test/api/auth/google/callback?next=/'
    ]) {
      process.env.GOOGLE_CALLBACK_URL = callbackUrl;
      assert.throws(() => passport.buildCallbackUrl({ headers: { host: 'api.example.test' } }));
    }
  });
});

test('production OAuth redirects only to a validated HTTPS frontend origin', async () => {
  await withEnvironment({
    NODE_ENV: 'production',
    FRONTEND_URL: 'https://academy.example.test/'
  }, async () => {
    const response = await request(buildApp())
      .get('/api/auth/google/callback');

    assert.equal(response.status, 302);
    assert.equal(
      response.headers.location,
      'https://academy.example.test/login?error=auth_failed'
    );
  });
});

test('production OAuth redirects reject missing, insecure, malformed, or non-origin frontend URLs', async () => {
  for (const frontendUrl of [
    undefined,
    'http://academy.example.test',
    'https://academy.example.test/path',
    'https://academy.example.test?next=/',
    'https://academy.example.test/#fragment',
    'https://user:pass@academy.example.test',
    'https://*.example.test',
    'https://localhost:5173',
    'not-a-url'
  ]) {
    await withEnvironment({
      NODE_ENV: 'production',
      FRONTEND_URL: frontendUrl
    }, async () => {
      const response = await request(buildApp())
        .get('/api/auth/google/callback');

      assert.equal(response.status, 500);
      assert.equal(response.headers.location, undefined);
    });
  }
});

test('local development retains the localhost OAuth redirect fallback', async () => {
  await withEnvironment({
    NODE_ENV: 'development',
    FRONTEND_URL: undefined
  }, async () => {
    const response = await request(buildApp())
      .get('/api/auth/google/callback');

    assert.equal(response.status, 302);
    assert.equal(
      response.headers.location,
      'http://localhost:5173/login?error=auth_failed'
    );
  });
});

test('Google profile with a verified email is accepted and normalized before lookup', async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  let createdUser;
  User.findOne = async (filter) => {
    assert.deepEqual(filter, { email: 'student@example.test' });
    return null;
  };
  User.create = async (user) => {
    createdUser = user;
    return user;
  };

  try {
    const user = await passport.findOrCreateGoogleUser({
      id: 'google-subject',
      displayName: 'Test Student',
      _json: { email_verified: true },
      emails: [{ value: ' Student@Example.test ' }]
    });
    assert.equal(user, createdUser);
    assert.equal(createdUser.email, 'student@example.test');
    assert.equal(createdUser.emailVerified, true);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test('Google profile with unverified, missing, or invalid email claims is rejected before lookup', async () => {
  const originalFindOne = User.findOne;
  const originalCreate = User.create;
  let databaseCalls = 0;
  User.findOne = async () => {
    databaseCalls += 1;
    return null;
  };
  User.create = async () => {
    databaseCalls += 1;
    return null;
  };

  try {
    for (const profile of [
      {
        _json: { email_verified: false },
        emails: [{ value: 'student@example.test' }]
      },
      {
        _json: {},
        emails: [{ value: 'student@example.test' }]
      },
      {
        _json: { email_verified: true },
        emails: []
      },
      {
        _json: { email_verified: true },
        emails: [{ value: 'not-an-email' }]
      }
    ]) {
      await assert.rejects(passport.findOrCreateGoogleUser(profile));
    }
    assert.equal(databaseCalls, 0);
  } finally {
    User.findOne = originalFindOne;
    User.create = originalCreate;
  }
});

test('valid OAuth state is consumed before redirecting with only an exchange code', async () => {
  await withOAuthStateStore(async (states) => {
    assert.equal(passport._strategies.google._stateStore, passport.oauthStateStore);
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    assert.equal(capture.startOptions.state, started.state);
    assert.deepEqual(capture.startOptions.scope, ['profile', 'email']);
    assert.equal(states.size, 1);
    assert.equal(states.has(createOAuthStateDigest(started.state)), true);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state, code: 'google-authorization-code' })
      .set('Cookie', started.cookie);
    assert.equal(response.status, 302);
    const redirect = new URL(response.headers.location);
    assert.equal(redirect.pathname, '/auth/callback');
    assert.match(redirect.searchParams.get('code'), /^[a-f0-9]{64}$/);
    assert.equal(redirect.searchParams.has('accessToken'), false);
    assert.equal(redirect.searchParams.has('userId'), false);
    assert.equal(states.size, 0);
    assertStateCookieCleared(response);
  });
});

test('OAuth initiation state cookie has short-lived secure browser attributes', async () => {
  await withOAuthStateStore(async (states) => {
    const capture = {};
    passport.authenticate = createPassportStub(capture);
    const started = await startGoogleFlow(buildApp(), capture);

    assert.equal(started.response.status, 302);
    assert.match(started.response.headers['set-cookie'][0], /HttpOnly/i);
    assert.match(started.response.headers['set-cookie'][0], /Secure/i);
    assert.match(started.response.headers['set-cookie'][0], /SameSite=Lax/i);
    assert.match(started.response.headers['set-cookie'][0], /Path=\/api\/auth\/google/i);
    assert.match(started.response.headers['set-cookie'][0], new RegExp(`Max-Age=${OAUTH_STATE_TTL_MS / 1000}`));
    assert.equal(states.size, 1);
  }, { nodeEnv: 'production' });
});

test('OAuth callback rejects missing state and clears the state cookie', async () => {
  await withOAuthStateStore(async () => {
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .set('Cookie', started.cookie);
    assert.equal(response.status, 302);
    assert.match(response.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(capture.callbackCalls, undefined);
    assertStateCookieCleared(response);
  });
});

test('OAuth callback rejects state that does not match the initiating cookie', async () => {
  await withOAuthStateStore(async () => {
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: '0'.repeat(64) })
      .set('Cookie', started.cookie);
    assert.equal(response.status, 302);
    assert.match(response.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(capture.callbackCalls, undefined);
    assertStateCookieCleared(response);
  });
});

test('OAuth callback rejects an expired state even when its cookie is replayed', async () => {
  await withOAuthStateStore(async (states) => {
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);
    states.get(createOAuthStateDigest(started.state)).expiresAt = new Date(Date.now() - 1);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state })
      .set('Cookie', started.cookie);
    assert.equal(response.status, 302);
    assert.match(response.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(capture.callbackCalls, undefined);
    assertStateCookieCleared(response);
  });
});

test('OAuth state cannot be reused after a successful callback', async () => {
  await withOAuthStateStore(async () => {
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    const first = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state, code: 'google-authorization-code' })
      .set('Cookie', started.cookie);
    assert.equal(first.status, 302);
    assertStateCookieCleared(first);

    const replay = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state })
      .set('Cookie', started.cookie);
    assert.equal(replay.status, 302);
    assert.match(replay.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(capture.callbackCalls, 1);
    assertStateCookieCleared(replay);
  });
});

test('OAuth authentication failure redirects safely and clears consumed state', async () => {
  await withOAuthStateStore(async () => {
    const capture = { failCallback: true };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state, code: 'google-authorization-code' })
      .set('Cookie', started.cookie);
    assert.equal(response.status, 302);
    assert.match(response.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(capture.callbackCalls, 1);
    assertStateCookieCleared(response);
  });
});

test('OAuth provider denial consumes validated state and clears the state cookie', async () => {
  await withOAuthStateStore(async (states) => {
    const capture = { user: createOAuthUser() };
    passport.authenticate = createPassportStub(capture);
    const app = buildApp();
    const started = await startGoogleFlow(app, capture);

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: started.state, error: 'access_denied' })
      .set('Cookie', started.cookie);

    assert.equal(response.status, 302);
    assert.match(response.headers.location, /\/login\?error=auth_failed$/);
    assert.equal(states.size, 0);
    assert.equal(capture.callbackCalls, undefined);
    assertStateCookieCleared(response);
  });
});

test('OAuth exchange returns an access token, sets the refresh cookie, and consumes the code once', async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const user = new User({ name: 'Test Student', email: 'student@example.test' });
  const code = 'b'.repeat(64);
  user.oauthExchangeCodeDigest = createOAuthExchangeCodeDigest(code);
  user.oauthExchangeCodeExpiresAt = new Date(Date.now() + 60 * 1000);
  let consumed = false;
  User.findOne = async () => user;
  User.findOneAndUpdate = async (filter, update) => {
    if (consumed ||
        filter.oauthExchangeCodeDigest !== user.oauthExchangeCodeDigest ||
        user.oauthExchangeCodeExpiresAt <= filter.oauthExchangeCodeExpiresAt.$gt) {
      return null;
    }
    consumed = true;
    user.oauthExchangeCodeDigest = null;
    user.oauthExchangeCodeExpiresAt = null;
    user.refreshTokens.push(...update.$push.refreshTokens.$each);
    user.lastLogin = update.$set.lastLogin;
    user.emailVerified = update.$set.emailVerified;
    return user;
  };

  try {
    const app = buildApp();
    const exchanged = await request(app)
      .post('/api/auth/oauth/exchange')
      .send({ code });
    assert.equal(exchanged.status, 200);
    assert.equal(exchanged.body.success, true);
    assert.equal(typeof exchanged.body.accessToken, 'string');
    assert.match(exchanged.headers['set-cookie'][0], /refreshToken=/);
    assert.match(exchanged.headers['set-cookie'][0], /HttpOnly/i);
    assert.equal(user.oauthExchangeCodeDigest, null);
    assert.equal(user.refreshTokens.length, 1);

    const reused = await request(app)
      .post('/api/auth/oauth/exchange')
      .send({ code });
    assert.equal(reused.status, 400);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test('OAuth exchange keeps its code available when atomic refresh-token persistence fails', async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  const user = new User({ name: 'Retry Student', email: 'retry@example.test' });
  const code = 'd'.repeat(64);
  user.oauthExchangeCodeDigest = createOAuthExchangeCodeDigest(code);
  user.oauthExchangeCodeExpiresAt = new Date(Date.now() + 60 * 1000);
  let failOnce = true;
  User.findOne = async () => user;
  User.findOneAndUpdate = async (_filter, update) => {
    if (failOnce) {
      failOnce = false;
      throw new Error('database unavailable');
    }

    user.oauthExchangeCodeDigest = null;
    user.oauthExchangeCodeExpiresAt = null;
    user.refreshTokens.push(...update.$push.refreshTokens.$each);
    user.lastLogin = update.$set.lastLogin;
    user.emailVerified = update.$set.emailVerified;
    return user;
  };

  try {
    const app = buildApp();
    const failed = await request(app)
      .post('/api/auth/oauth/exchange')
      .send({ code });
    assert.equal(failed.status, 500);
    assert.equal(failed.headers['set-cookie'], undefined);
    assert.doesNotMatch(failed.text, /database unavailable/i);
    assert.ok(user.oauthExchangeCodeDigest);

    const retry = await request(app)
      .post('/api/auth/oauth/exchange')
      .send({ code });
    assert.equal(retry.status, 200);
    assert.equal(user.oauthExchangeCodeDigest, null);
    assert.equal(user.refreshTokens.length, 1);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});

test('OAuth exchange rejects an expired code', async () => {
  const originalFindOne = User.findOne;
  const originalFindOneAndUpdate = User.findOneAndUpdate;
  User.findOne = async () => null;
  User.findOneAndUpdate = async () => null;
  try {
    const response = await request(buildApp())
      .post('/api/auth/oauth/exchange')
      .send({ code: 'c'.repeat(64) });
    assert.equal(response.status, 400);
    assert.match(response.body.message, /expired|invalid/i);
  } finally {
    User.findOne = originalFindOne;
    User.findOneAndUpdate = originalFindOneAndUpdate;
  }
});
