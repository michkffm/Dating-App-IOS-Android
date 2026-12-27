"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

const uuid = "059890D5-161B-4591-8C1C-46296AE9C5C6";
const other = "B37721F1-CF5A-471E-9DC8-C3F97D93699E";
const ios = "com.apple.CoreSimulator.SimRuntime.iOS-27-2";
const tv = "com.apple.CoreSimulator.SimRuntime.tvOS-27-2";
const device = { udid: uuid, state: "Booted", isAvailable: true,
  deviceTypeIdentifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-18-Pro" };

function run(args, { raw = JSON.stringify({ devices: { [ios]: [device] } }), simStatus = 0, simDiagnostic = "", expoStatus = 0, nativeProject = "ready" } = {}) {
  const d = mkdtempSync(join(tmpdir(), "heartpulse-demo-command-"));
  const bin = join(d, "node_modules", ".bin");
  try {
    mkdirSync(bin, { recursive: true });
    mkdirSync(join(d, "scripts"));
    if (nativeProject !== "missing") mkdirSync(join(d, "ios"));
    if (["ready", "ambiguous", "truncated"].includes(nativeProject)) {
      const project = join(d, "ios", "HeartPulse.xcodeproj");
      mkdirSync(project);
      writeFileSync(join(project, "project.pbxproj"), nativeProject === "truncated" ? "" : "// Synthetic native project fixture");
      if (nativeProject === "ambiguous") {
        const secondProject = join(d, "ios", "Other.xcodeproj");
        mkdirSync(secondProject);
        writeFileSync(join(secondProject, "project.pbxproj"), "// A different project");
      }
    }
    copyFileSync(join(__dirname, "../package.json"), join(d, "package.json"));
    copyFileSync(join(__dirname, "../scripts/demo-simulator.cjs"), join(d, "scripts", "demo-simulator.cjs"));
    const shim = (name, source) => writeFileSync(join(bin, name), "#!/usr/bin/env node\n" + source, { mode: 0o700 });
    shim("xcrun", `
      const fs = require("node:fs");
      fs.appendFileSync("trace", JSON.stringify(["xcrun", process.argv.slice(2)]) + "\\n");
      process.stdout.write(process.env.FIXTURE_SIM);
      process.stderr.write(process.env.FIXTURE_SIM_DIAGNOSTIC);
      process.exitCode = Number(process.env.FIXTURE_SIM_STATUS);
    `);
    shim("expo", `
      const fs = require("node:fs");
      const { EXPO_OFFLINE, EXPO_NO_TELEMETRY, EXPO_NO_DOTENV, EXPO_PUBLIC_LIVE_ENABLED, EXPO_PUBLIC_API_ORIGIN, DEVELOPER_DIR } = process.env;
      fs.appendFileSync("trace", JSON.stringify(["expo", process.argv.slice(2),
        { EXPO_OFFLINE, EXPO_NO_TELEMETRY, EXPO_NO_DOTENV, EXPO_PUBLIC_LIVE_ENABLED, EXPO_PUBLIC_API_ORIGIN, DEVELOPER_DIR }]) + "\\n");
      process.exitCode = Number(process.env.FIXTURE_EXPO_STATUS);
    `);
    const result = spawnSync("npm", ["run", "--silent", "ios:simulator:demo", "--", ...args], {
      cwd: d, encoding: "utf8", timeout: 12_000,
      env: { PATH: process.env.PATH, HOME: d,
        EXPO_OFFLINE: "0", EXPO_NO_TELEMETRY: "0", EXPO_NO_DOTENV: "0", EXPO_PUBLIC_LIVE_ENABLED: "true", EXPO_PUBLIC_API_ORIGIN: "https://example.invalid",
        DEVELOPER_DIR: "/Example/Xcode.app/Contents/Developer", FIXTURE_SIM: raw,
        FIXTURE_SIM_STATUS: String(simStatus), FIXTURE_SIM_DIAGNOSTIC: simDiagnostic, FIXTURE_EXPO_STATUS: String(expoStatus) },
    });
    if (result.error) throw result.error;
    let trace;
    try { trace = readFileSync(join(d, "trace"), "utf8").trim().split("\n").map(line => JSON.parse(line)); }
    catch (error) { if (error.code !== "ENOENT") throw error; trace = []; }
    return { ...result, trace };
  } finally {
    rmSync(d, { recursive: true, force: true });
  }
}

for (const nativeProject of ["missing", "empty"]) {
  test("does not start Expo Prebuild when the native project is " + nativeProject, () => {
    const r = run([uuid], { nativeProject });
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(r.trace, []);
    assert.match(r.stderr, /one unambiguous, nonempty iOS Xcode project/);
  });
}

for (const nativeProject of ["ambiguous", "truncated"]) {
  test("does not start Xcode or Expo with an " + nativeProject + " native project fixture", () => {
    const r = run([uuid], { nativeProject });
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(r.trace, []);
    assert.match(r.stderr, /one unambiguous, nonempty iOS Xcode project/);
  });
}

const simCall = ["xcrun", ["simctl", "list", "devices", "booted", "--json"]];

test("npm dispatches Release to only the chosen iPhone UUID with the demo override", () => {
  const result = run([uuid.toLowerCase()], { raw: JSON.stringify({ devices: { [ios]: [device, { ...device, udid: other }] } }) });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.trace, [simCall, ["expo",
    ["run:ios", "--configuration", "Release", "--no-bundler", "--no-install", "--device", uuid],
    { EXPO_OFFLINE: "1", EXPO_NO_TELEMETRY: "1", EXPO_NO_DOTENV: "1", EXPO_PUBLIC_LIVE_ENABLED: "false", EXPO_PUBLIC_API_ORIGIN: "",
      DEVELOPER_DIR: "/Example/Xcode.app/Contents/Developer" }]]);
});

for (const [name, args] of [["missing UUID", []], ["device name", ["iPhone 18 Pro"]],
  ["extra Expo argument", [uuid, "--binary"]], ["non-simulator device identifier", ["00008101-0012345E0C10001E"]]]) {
  test("refuses " + name + " without calling Xcode or Expo", () => {
    const r = run(args);
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(r.trace, []);
  });
}

for (const [name, opts] of [
  ["unmatched UUID", { raw: JSON.stringify({ devices: { [ios]: [{ ...device, udid: other }] } }) }],
  ["shutdown device", { raw: JSON.stringify({ devices: { [ios]: [{ ...device, state: "Shutdown" }] } }) }],
  ["unavailable device", { raw: JSON.stringify({ devices: { [ios]: [{ ...device, isAvailable: false }] } }) }],
  ["iPad", { raw: JSON.stringify({ devices: { [ios]: [{ ...device, deviceTypeIdentifier: "com.apple.CoreSimulator.SimDeviceType.iPad-Pro" }] } }) }],
  ["tvOS", { raw: JSON.stringify({ devices: { [tv]: [device] } }) }],
  ["ambiguous UUID", { raw: JSON.stringify({ devices: { [ios]: [device], [tv]: [device] } }) }],
  ["malformed list", { raw: '{"devices":[}' }],
  ["simctl failure", { simStatus: 5 }],
]) {
  test("refuses " + name + " before calling Expo", () => {
    const r = run([uuid], opts);
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(r.trace, [simCall]);
    assert.ok(!r.stderr.includes(uuid), "diagnostics must not show simulator identifiers");
  });
}

test("identifies incompatible CoreSimulator even when simctl exits zero, without logging its output", () => {
  const internal = "/example/private/" + uuid;
  for (const simStatus of [0, 5]) {
    const r = run([uuid], { simStatus, simDiagnostic: internal + ": CoreSimulator is out of date. Current version (1174.21.0) is older than build version (1215.3.0). Simulator device support disabled." });
    assert.equal(r.status, 1, r.stderr);
    assert.deepEqual(r.trace, [simCall]);
    assert.match(r.stderr, /incompatible CoreSimulator/);
    assert.ok(!r.stderr.includes(internal) && !r.stderr.includes("1174.21.0"));
  }
});

test("treats unrelated tool diagnostics as generic and keeps paths private", () => {
  const internal = "/example/private/" + uuid;
  const r = run([uuid], { simStatus: 5, simDiagnostic: "Failed to read " + internal });
  assert.equal(r.status, 1);
  assert.deepEqual(r.trace, [simCall]);
  assert.match(r.stderr, /Could not verify the iOS simulator/);
  assert.ok(!r.stderr.includes(internal));
});

test("propagates an Expo build failure instead of reporting success", () => {
  const r = run([uuid], { expoStatus: 7 });
  assert.equal(r.status, 7);
  assert.equal(r.trace.length, 2);
});

test("the npm demo launch keeps iOS requests and remote profile images off", async () => {
  const result = run([uuid]);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.trace.length, 2);
  assert.equal(result.trace[1][0], "expo");
  const env = result.trace[1][2];
  const { runInNewContext } = require("node:vm");
  const code = readFileSync(join(__dirname, "../src/live-api.js"), "utf8")
    .replace(/^import .* from "(?:react-native|\.\/native-transport\.cjs)";\s*$/gm, "")
    .replace(/^export /gm, "");
  const calls = { headers: 0, fetch: 0 };
  const entry = runInNewContext(code + "\n;({ LIVE_ENABLED, api, photoSource });", {
    URL, Platform: { OS: "ios" }, __DEV__: false, process: { env },
    transportHeaders() { calls.headers++; throw new Error("Demo must not prepare auth"); },
    fetch() { calls.fetch++; throw new Error("Demo must not use the network"); },
  });
  assert.equal(entry.LIVE_ENABLED, false);
  assert.equal(entry.photoSource("/api/photos/fixture_image", "fixture-only"), null);
  await assert.rejects(entry.api("/api/discover"), error => error.status === 0);
  assert.deepEqual(calls, { headers: 0, fetch: 0 });
});
