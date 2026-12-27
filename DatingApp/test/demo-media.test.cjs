const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");
const { transportHeaders } = require("../src/native-transport.cjs");

// Evaluate the actual helpers without Expo or a network. Only replace the
// two dependency imports and strip export keywords for the Node fixture.
const source = readFileSync(join(__dirname, "../src/live-api.js"), "utf8")
  .replace(/^import .* from "(?:react-native|\.\/native-transport\.cjs)";\s*$/gm, "")
  .replace(/^export /gm, "");
function helpers(platform, enabled) {
  const calls = { headers: 0, fetch: 0 };
  const entry = runInNewContext(source + "\n;({ api, photoSource });", {
    URL, Platform: { OS: platform }, __DEV__: false,
    process: { env: { EXPO_PUBLIC_LIVE_ENABLED: enabled, EXPO_PUBLIC_API_ORIGIN: "https://example.invalid" } },
    transportHeaders(...args) { calls.headers++; return transportHeaders(...args); },
    fetch() { calls.fetch++; throw Error("No fetch in the offline check"); },
  });
  return { ...entry, calls };
}

test("a local demo cannot create a remote image source even with the API origin configured", async () => {
  for (const platform of ["ios", "android", "web"]) {
    for (const enabled of [undefined, "false"]) {
      const fixture = helpers(platform, enabled);
      assert.equal(fixture.photoSource("/api/photos/fixture_image", "fixture-only"), null, platform);
      await assert.rejects(fixture.api("/api/discover"), error => error.status === 0);
      assert.deepEqual(fixture.calls, { headers: 0, fetch: 0 });
    }
  }
});

test("opt-in media still identifies the native request and keeps the web path relative", () => {
  for (const platform of ["ios", "android", "web"]) {
    const { photoSource, calls } = helpers(platform, "true");
    const path = "/api/photos/fixture_image";
    const photo = photoSource(path, "fixture-only");
    assert.equal(photo.uri, platform === "web" ? path : "https://example.invalid" + path);
    assert.deepEqual(photo.headers, platform === "web" ? undefined : {
      "X-HeartPulse-Native": "1", Authorization: "Bearer fixture-only"
    });
    assert.equal(photoSource("/not-a-photo"), null);
    assert.deepEqual(calls, { headers: platform === "web" ? 0 : 1, fetch: 0 });
  }
});
