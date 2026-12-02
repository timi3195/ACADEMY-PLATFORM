const mongoose = require("mongoose");

const oauthStateSchema = new mongoose.Schema({
  stateDigest: {
    type: String,
    required: true,
    unique: true
  },
  expiresAt: {
    type: Date,
    required: true
  }
}, {
  versionKey: false
});

oauthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.OAuthState ||
  mongoose.model("OAuthState", oauthStateSchema);
