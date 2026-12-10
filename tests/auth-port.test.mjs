import assert from "node:assert/strict";
import test from "node:test";

import { AUTH_SESSION_KEY } from "../src/features/account/lib/auth.mjs";
import {
  createAuthPort,
  createLiveAuthPort,
  createLocalAuthPort,
  findLeakedPublicAuthSecrets,
  getAuthEnvConfig,
  isLiveAuthEnabled,
  resolveAuthMode,
} from "../src/features/account/lib/auth-port.mjs";

function createMemoryStorage() {
  /** @type {Map<string, string>} */
  const map = new Map();
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

test("resolveAuthMode defaults to local when AUTH_ENABLED is unset or false", () => {
  assert.equal(resolveAuthMode({}), "local");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "" }), "local");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "false" }), "local");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "0" }), "local");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "no" }), "local");
  assert.equal(isLiveAuthEnabled({}), false);
  assert.equal(isLiveAuthEnabled({ AUTH_ENABLED: "false" }), false);
});

test("resolveAuthMode returns live only when AUTH_ENABLED is explicitly enabled", () => {
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "true" }), "live");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: " TRUE " }), "live");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "1" }), "live");
  assert.equal(resolveAuthMode({ AUTH_ENABLED: "yes" }), "live");
  assert.equal(isLiveAuthEnabled({ AUTH_ENABLED: "true" }), true);
});

test("createLocalAuthPort wraps auth.mjs state transitions over injected storage", () => {
  const storage = createMemoryStorage();
  const port = createLocalAuthPort(storage);

  assert.equal(port.mode, "local");
  assert.equal(port.provider, null);
  assert.equal(port.userId, null);
  assert.deepEqual(port.load(), { mode: "guest" });

  const named = port.setDisplayName("Alex");
  assert.equal(named.mode, "named");
  assert.equal(named.displayName, "Alex");
  assert.match(storage.getItem(AUTH_SESSION_KEY), /Alex/);
  assert.deepEqual(port.load(), { mode: "named", displayName: "Alex" });

  const invalid = port.saveContactLabel("not-an-email");
  assert.deepEqual(invalid, { ok: false, error: "invalid_email" });

  const pending = port.saveContactLabel("reviewer@example.com");
  assert.equal(pending.ok, true);
  assert.equal(pending.state.mode, "contact-label-pending");
  assert.equal(pending.state.email, "reviewer@example.com");

  const confirmed = port.confirmContactLabel();
  assert.equal(confirmed.mode, "named");
  assert.equal(confirmed.displayName, "reviewer");
  assert.equal(confirmed.email, "reviewer@example.com");

  const cleared = port.signOut();
  assert.deepEqual(cleared, { mode: "guest" });
  assert.equal(storage.getItem(AUTH_SESSION_KEY), null);
});

test("createLocalAuthPort supports lazy storage resolvers and null storage safely", () => {
  const storage = createMemoryStorage();
  let available = false;
  const port = createLocalAuthPort(() => (available ? storage : null));

  assert.deepEqual(port.load(), { mode: "guest" });
  available = true;
  port.setDisplayName("Jordan");
  assert.deepEqual(port.load(), { mode: "named", displayName: "Jordan" });

  const serverSafePort = createLocalAuthPort();
  assert.deepEqual(serverSafePort.load(), { mode: "guest" });
});

test("createAuthPort selects local by default and supports typed live adapters", () => {
  const storage = createMemoryStorage();
  const defaultPort = createAuthPort({ env: {}, storage });
  assert.equal(defaultPort.mode, "local");
  assert.equal(defaultPort.provider, null);
  assert.equal(defaultPort.userId, null);

  const unconfiguredLive = createAuthPort({ env: { AUTH_ENABLED: "true" }, storage });
  assert.equal(unconfiguredLive.mode, "live");
  assert.equal(unconfiguredLive.provider, null);
  assert.equal(unconfiguredLive.userId, null);
  assert.deepEqual(unconfiguredLive.load(), { mode: "guest" });
  assert.deepEqual(unconfiguredLive.saveContactLabel("user@example.com"), {
    ok: false,
    error: "live_auth_unconfigured",
  });

  let signedOut = false;
  const hydratedLive = createLiveAuthPort({
    session: {
      userId: "usr_123",
      provider: "github",
      displayName: "Mark",
      email: "mark@example.com",
    },
    signOut() {
      signedOut = true;
      return { mode: "guest" };
    },
  });

  assert.equal(hydratedLive.mode, "live");
  assert.equal(hydratedLive.provider, "github");
  assert.equal(hydratedLive.userId, "usr_123");
  assert.deepEqual(hydratedLive.load(), {
    mode: "named",
    displayName: "Mark",
    email: "mark@example.com",
  });
  assert.deepEqual(hydratedLive.signOut(), { mode: "guest" });
  assert.equal(signedOut, true);
});

test("getAuthEnvConfig and findLeakedPublicAuthSecrets classify provider pairs and leaks", () => {
  const localConfig = getAuthEnvConfig({});
  assert.equal(localConfig.mode, "local");
  assert.equal(localConfig.enabled, false);
  assert.equal(localConfig.ok, false);
  assert.deepEqual(localConfig.configuredProviders, []);

  const validGoogle = getAuthEnvConfig({
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GOOGLE_ID: "google-client-id",
    AUTH_GOOGLE_SECRET: "google-client-secret",
  });
  assert.equal(validGoogle.mode, "live");
  assert.equal(validGoogle.enabled, true);
  assert.equal(validGoogle.ok, true);
  assert.deepEqual(validGoogle.configuredProviders, ["google"]);

  const partialGithub = getAuthEnvConfig({
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GITHUB_ID: "github-client-id",
  });
  assert.equal(partialGithub.ok, false);
  assert.equal(partialGithub.providers.github.partial, true);

  const leaks = findLeakedPublicAuthSecrets({
    NEXT_PUBLIC_AUTH_SECRET: "exposed",
    NEXT_PUBLIC_AUTH_GITHUB_SECRET: "exposed-gh",
    NEXT_PUBLIC_SITE_URL: "https://example.com",
    NEXT_PUBLIC_AUTH_GOOGLE_SECRET: "   ",
  });
  assert.deepEqual(leaks, [
    "NEXT_PUBLIC_AUTH_GITHUB_SECRET",
    "NEXT_PUBLIC_AUTH_SECRET",
  ]);
});
