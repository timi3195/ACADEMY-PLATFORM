const googleOAuth = require("passport-google-oauth20");

class MockGoogleOAuthStrategy {
  constructor(options, verifyCallback) {
    this.name = "google";
    this.options = options;
    this.verifyCallback = verifyCallback;
  }

  authenticate() {
    this.error(new Error("Google OAuth is not available in this test."));
  }
}

googleOAuth.Strategy = MockGoogleOAuthStrategy;

module.exports = MockGoogleOAuthStrategy;
