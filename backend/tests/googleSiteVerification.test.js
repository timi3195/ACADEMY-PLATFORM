const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const request = require("supertest");

process.env.GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "test-client-id";
process.env.GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "test-client-secret";
process.env.JWT_SECRET = process.env.JWT_SECRET || "site-verification-test-secret";
process.env.NODE_ENV = "test";

const app = require("../app");
const verificationDirectory = path.join(__dirname, "..", "google-site-verification");

test("Google verification file is served verbatim at the backend root", async () => {
  const filenames = fs.readdirSync(verificationDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && /\.html$/i.test(entry.name))
    .map((entry) => entry.name);
  assert.equal(filenames.length, 1);

  const expected = fs.readFileSync(path.join(verificationDirectory, filenames[0]));
  const publicFilename = filenames[0].replace(/\s\(\d+\)(?=\.html$)/i, "");
  const response = await request(app).get(`/${encodeURIComponent(publicFilename)}`);
  const actual = Buffer.from(response.text || "");
  const hash = (value) => crypto.createHash("sha256").update(value).digest("hex");
  const fileAfterRequest = fs.readFileSync(path.join(verificationDirectory, filenames[0]));

  assert.equal(response.status, 200);
  assert.match(response.headers["content-type"], /^text\/html(?:;|$)/i);
  assert.equal(response.headers.location, undefined);
  assert.equal(actual.length, expected.length);
  assert.equal(hash(actual), hash(expected));
  assert.equal(hash(fileAfterRequest), hash(expected));
});

test("incorrect verification filenames return 404", async () => {
  const response = await request(app).get("/not-the-google-verification-file.html");
  assert.equal(response.status, 404);
});

test("traversal-shaped paths cannot serve files outside the verification directory", async () => {
  for (const pathname of [
    "/..%2Fapp.js",
    "/%2e%2e%2fapp.js",
    "/%2e%2e%5capp.js"
  ]) {
    const response = await request(app).get(pathname);
    assert.notEqual(response.status, 200);
    assert.doesNotMatch(response.text || "", /configureGoogleSiteVerification/);
  }
});

test("verification route does not shadow the root health endpoints", async () => {
  const root = await request(app).get("/");
  assert.equal(root.status, 200);
  assert.equal(root.body.success, true);

  const health = await request(app).get("/health");
  assert.ok([200, 503].includes(health.status));
  assert.ok(["healthy", "unhealthy"].includes(health.body.status));
});
