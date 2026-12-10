#!/usr/bin/env node

import { getAuthEnvConfig } from "../src/features/account/lib/auth-port.mjs";
import { canUseLiveQwen, getQwenConfig, isLiveQwenAnalysisEnabled } from "../src/features/analysis/lib/qwen-analyze.mjs";

const args = process.argv.slice(2);
const targetArg = args.find((arg) => arg.startsWith("--target="));
const rawTarget = (targetArg ? targetArg.split("=")[1] : "local").toLowerCase();
const target = rawTarget === "local-analysis" ? "local" : rawTarget;

if (!["local", "demo", "live"].includes(target)) {
  console.error("Invalid --target value. Use --target=local or --target=live.");
  process.exit(1);
}

const isLiveRequested = isLiveQwenAnalysisEnabled();
const config = getQwenConfig();
const authConfig = getAuthEnvConfig();

const failures = [];
const warnings = [];

function checkUrl(raw, label) {
  if (!raw) return;
  try {
    new URL(raw);
  } catch {
    failures.push(`${label} must be a valid URL.`);
  }
}

checkUrl(process.env.QWEN_BASE_URL, "QWEN_BASE_URL");
checkUrl(process.env.PANDEV_API_BASE, "PANDEV_API_BASE");

if (target === "local" || target === "demo") {
  if (isLiveRequested) {
    failures.push(
      "Local-analysis deploy target forbids live upstream calls. Unset QWEN_LIVE_ANALYSIS / USE_LIVE_QWEN.",
    );
  }

  if (process.env.DASHSCOPE_API_KEY) {
    warnings.push(
      "DASHSCOPE_API_KEY is set, but local analysis is still used because QWEN_LIVE_ANALYSIS is disabled.",
    );
  }

  if (authConfig.enabled) {
    failures.push(
      "Local-analysis deploy target forbids live auth. Unset AUTH_ENABLED or set AUTH_ENABLED=false.",
    );
  }

  if (!authConfig.enabled && authConfig.hasSecret) {
    warnings.push(
      "AUTH_SECRET is set, but browser-local profile mode is still used because AUTH_ENABLED is disabled.",
    );
  }
}

if (target === "live") {
  if (!isLiveRequested) {
    failures.push("Live deploy target requires QWEN_LIVE_ANALYSIS=true (or USE_LIVE_QWEN=1).");
  }

  if (!config.ok) {
    failures.push("Live deploy target requires DASHSCOPE_API_KEY.");
  }

  if (!process.env.QWEN_MODEL || String(process.env.QWEN_MODEL).trim().length === 0) {
    failures.push("Live deploy target requires QWEN_MODEL.");
  }
}

if (authConfig.enabled) {
  if (!authConfig.hasSecret) {
    failures.push("Live auth (AUTH_ENABLED=true) requires AUTH_SECRET.");
  } else if (authConfig.secretLength < 32) {
    warnings.push("AUTH_SECRET should be at least 32 characters for live auth deployments.");
  }

  if (authConfig.providers.google.partial) {
    failures.push(
      "Live auth requires both AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET when configuring Google OAuth.",
    );
  }

  if (authConfig.providers.github.partial) {
    failures.push(
      "Live auth requires both AUTH_GITHUB_ID and AUTH_GITHUB_SECRET when configuring GitHub OAuth.",
    );
  }

  if (authConfig.configuredProviders.length === 0) {
    failures.push(
      "Live auth (AUTH_ENABLED=true) requires at least one configured OAuth provider pair (AUTH_GOOGLE_ID + AUTH_GOOGLE_SECRET or AUTH_GITHUB_ID + AUTH_GITHUB_SECRET).",
    );
  }
}

if (Boolean(String(process.env.NEXT_PUBLIC_QWEN_API_KEY || "").trim())) {
  failures.push("NEXT_PUBLIC_QWEN_API_KEY must never be set (server secret leakage risk).");
}

if (Boolean(String(process.env.NEXT_PUBLIC_PANDEV_API_KEY || "").trim())) {
  failures.push("NEXT_PUBLIC_PANDEV_API_KEY must never be set (server secret leakage risk).");
}

for (const leakedKey of authConfig.leakedPublicKeys) {
  failures.push(`${leakedKey} must never be set (server secret leakage risk).`);
}

if (!config.ok && target === "live") {
  failures.push("Live deploy target has no usable Qwen config.");
}

console.log(`Deploy env validation target: ${target === "live" ? "live" : "local-analysis"}`);
console.log(`- Live analysis requested: ${isLiveRequested ? "yes" : "no"}`);
console.log(`- API key configured: ${config.ok ? "yes" : "no"}`);
console.log(`- Live calls executable: ${canUseLiveQwen() ? "yes" : "no"}`);
console.log(`- Auth mode: ${authConfig.mode}`);
console.log(`- Live auth enabled: ${authConfig.enabled ? "yes" : "no"}`);
console.log(`- Live auth configured: ${authConfig.ok ? "yes" : "no"}`);

for (const warning of warnings) {
  console.warn(`WARNING: ${warning}`);
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`ERROR: ${failure}`);
  }
  process.exit(1);
}

console.log("Deploy env validation passed.");
