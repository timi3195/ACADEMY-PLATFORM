const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const request = require("supertest");
const { configureCors, getAllowedOrigins } = require("../config/cors");

const withEnvironment = async (updates, run) => {
  const originalValues = Object.fromEntries(
    Object.keys(updates).map((key) => [key, process.env[key]])
  );
  for (const [key, value] of Object.entries(updates)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  try {
    await run();
  } finally {
    for (const [key, value] of Object.entries(originalValues)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
};

const buildApp = () => {
  const app = express();
  configureCors(app);
  app.get("/health", (_req, res) => res.json({ success: true }));
  return app;
};

const preflight = (app, origin) => request(app)
  .options("/health")
  .set("Origin", origin)
  .set("Access-Control-Request-Method", "GET");

test("production CORS allows only configured and exact built-in HTTPS origins", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: "https://academy.example.test/",
    VERCEL_FRONTEND_URL: "https://preview.example.test",
    FRONTEND_ORIGINS: "https://admin.example.test, https://staff.example.test"
  }, async () => {
    const origins = getAllowedOrigins();
    assert.ok(origins.includes("https://academy.example.test"));
    assert.ok(origins.includes("https://preview.example.test"));
    assert.ok(origins.includes("https://admin.example.test"));
    assert.ok(origins.includes("https://staff.example.test"));
    assert.ok(origins.every((origin) => origin.startsWith("https://")));
    assert.ok(origins.every((origin) => !origin.includes("*")));

    const response = await preflight(buildApp(), "https://academy.example.test");
    assert.equal(response.status, 204);
    assert.equal(response.headers["access-control-allow-origin"], "https://academy.example.test");
    assert.equal(response.headers["access-control-allow-credentials"], "true");
  });
});

test("production CORS rejects localhost origins and invalid local or HTTP configuration", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: undefined,
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: undefined
  }, async () => {
    const response = await preflight(buildApp(), "http://localhost:5173");
    assert.equal(response.status, 500);
    assert.equal(response.headers["access-control-allow-origin"], undefined);
  });

  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: "http://academy.example.test",
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: undefined
  }, async () => {
    assert.throws(() => buildApp(), /exact HTTPS origins/i);
  });

  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: undefined,
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: "https://localhost:5173"
  }, async () => {
    assert.throws(() => buildApp(), /exact HTTPS origins/i);
  });
});

test("production CORS rejects unapproved origins", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: "https://academy.example.test",
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: undefined
  }, async () => {
    const response = await preflight(buildApp(), "https://attacker.example.test");
    assert.equal(response.status, 500);
    assert.equal(response.headers["access-control-allow-origin"], undefined);
  });
});

test("development CORS continues to allow localhost origins", async () => {
  await withEnvironment({
    NODE_ENV: "development",
    FRONTEND_URL: undefined,
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: undefined
  }, async () => {
    const response = await preflight(buildApp(), "http://localhost:5173");
    assert.equal(response.status, 204);
    assert.equal(response.headers["access-control-allow-origin"], "http://localhost:5173");
  });
});

test("CORS rejects wildcard origins rather than reflecting them with credentials", async () => {
  await withEnvironment({
    NODE_ENV: "production",
    FRONTEND_URL: undefined,
    VERCEL_FRONTEND_URL: undefined,
    FRONTEND_ORIGINS: "https://*.example.test"
  }, async () => {
    assert.throws(() => buildApp(), /exact HTTPS origins/i);
  });
});
