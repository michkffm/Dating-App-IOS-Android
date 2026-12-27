"use strict";

const { spawnSync } = require("node:child_process");
const { readdirSync, lstatSync } = require("node:fs");
const { resolve, join } = require("node:path");

const PROJECT = resolve(__dirname, "..");

function hasExistingIOSProject() {
  const ios = join(PROJECT, "ios");
  try {
    if (!lstatSync(ios).isDirectory()) return false;
    const projects = readdirSync(ios, { withFileTypes: true })
      .filter((entry) => entry.name.endsWith(".xcodeproj"));
    // A native directory may contain a second project or a truncated checkout.
    // In either case, don't delegate the choice of project to Expo.
    if (projects.length !== 1 || !projects[0].isDirectory()) return false;
    const project = lstatSync(join(ios, projects[0].name, "project.pbxproj"), { throwIfNoEntry: false });
    return project?.isFile() === true && project.size > 0;
  } catch {
    return false;
  }
}

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const IOS_RUNTIME = /^com\.apple\.CoreSimulator\.SimRuntime\.iOS-[0-9-]+$/;
const IPHONE = /^com\.apple\.CoreSimulator\.SimDeviceType\.iPhone-/;

function selectBootedIPhone(raw, requested) {
  const { devices } = JSON.parse(raw);
  if (!devices || typeof devices !== "object" || Array.isArray(devices)) return null;
  const matches = [];
  for (const [runtime, list] of Object.entries(devices)) {
    if (!Array.isArray(list)) return null;
    for (const device of list) {
      if (typeof device?.udid === "string" && device.udid.toUpperCase() === requested) {
        matches.push({ runtime, device });
      }
    }
  }
  if (matches.length !== 1) return null;
  const [{ runtime, device }] = matches;
  if (!IOS_RUNTIME.test(runtime) || device.isAvailable !== true || device.state !== "Booted" ||
      typeof device.deviceTypeIdentifier !== "string" || !IPHONE.test(device.deviceTypeIdentifier)) return null;
  return requested;
}

function main(args) {
  if (args.length !== 1 || !UUID.test(args[0])) {
    console.error("Usage: npm run ios:simulator:demo -- <booted iPhone simulator UUID>");
    return 1;
  }

  // Do not let run:ios implicitly create native files in this checkout.
  if (!hasExistingIOSProject()) {
    console.error("The demo requires one unambiguous, nonempty iOS Xcode project. Expo was not started.");
    return 1;
  }

  const probe = spawnSync("xcrun", ["simctl", "list", "devices", "booted", "--json"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 10_000,
    maxBuffer: 1024 * 1024,
  });
  const diagnostic = typeof probe.stderr === "string" ? probe.stderr : "";
  if (/\bCoreSimulator is out of date[.][^\r\n]*Simulator device support disabled/i.test(diagnostic)) {
    console.error("Xcode reports an incompatible CoreSimulator. Simulator support is disabled; Expo was not started.");
    return 1;
  }
  let device;
  try {
    if (probe.error || probe.signal || probe.status !== 0) throw new Error("Simulator preflight failed");
    device = selectBootedIPhone(probe.stdout, args[0].toUpperCase());
  } catch {
    // Never print raw Xcode output: it may contain local paths or device IDs.
    console.error("Could not verify the iOS simulator with Xcode; Expo was not started.");
    return 1;
  }
  if (!device) {
    console.error("Choose a unique, available and already booted iPhone simulator UUID.");
    return 1;
  }

  // Set the application's demo flags even if the caller has a
  // live environment. Expo itself may still resolve native build dependencies.
  const result = spawnSync("expo", ["run:ios", "--configuration", "Release", "--no-bundler", "--no-install", "--device", device], {
    cwd: PROJECT,
    stdio: "inherit",
    env: { ...process.env, EXPO_OFFLINE: "1", EXPO_NO_TELEMETRY: "1", EXPO_NO_DOTENV: "1", EXPO_PUBLIC_LIVE_ENABLED: "false", EXPO_PUBLIC_API_ORIGIN: "" },
  });
  if (result.error || result.signal) console.error("The Expo demo build could not finish.");
  return result.status ?? 1;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
