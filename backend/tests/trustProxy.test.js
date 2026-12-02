const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const configureTrustProxy = require("../config/trustProxy");

const buildApp = (trustedProxyHops) => {
  const app = express();
  configureTrustProxy(app, trustedProxyHops);
  app.get("/ip", (req, res) => res.json({ ip: req.ip }));
  return app;
};

test("proxy trust is disabled unless an explicit hop count is configured", async () => {
  const app = buildApp(undefined);
  const response = await request(app)
    .get("/ip")
    .set("X-Forwarded-For", "198.51.100.24");

  assert.notEqual(response.body.ip, "198.51.100.24");
});

test("configured proxy hop count makes req.ip use the trusted forwarded client address", async () => {
  const app = buildApp("1");
  const response = await request(app)
    .get("/ip")
    .set("X-Forwarded-For", "198.51.100.24");

  assert.equal(response.body.ip, "198.51.100.24");
});

test("invalid proxy hop counts fail startup validation", () => {
  for (const value of ["", "-1", "1.5", "true", "9007199254740992"]) {
    assert.throws(() => buildApp(value), /TRUST_PROXY_HOPS must be a non-negative integer/);
  }
});
