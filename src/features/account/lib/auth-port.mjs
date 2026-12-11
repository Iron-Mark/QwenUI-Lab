/**
 * Local-safe auth adapter boundary and deploy-env mode resolution.
 *
 * Defaults to browser-local profile mode (`local`) when `AUTH_ENABLED` is unset
 * or false, requiring zero external OAuth or database secrets.
 *
 * Browser-local profile mode is the final product design; no external OAuth is planned.
 */

import {
  clearAuthState as clearAuthStateWithStorage,
  confirmContactLabel as confirmContactLabelWithStorage,
  deriveDisplayNameFromEmail,
  isValidEmail,
  loadAuthState as loadAuthStateFromStorage,
  normalizeDisplayName,
  requestContactLabel as requestContactLabelWithStorage,
  setDisplayName as setDisplayNameWithStorage,
} from "./auth.mjs";

export const AUTH_PORT_MODES = Object.freeze(["local", "live"]);

/** @typedef {"local" | "live"} AuthPortMode */
/** @typedef {import("./auth.mjs").AuthState} AuthState */
/** @typedef {{ ok: true; state: AuthState } | { ok: false; error: string }} SaveContactLabelResult */
/**
 * @typedef {object} AuthPort
 * @property {AuthPortMode} mode
 * @property {string | null} provider
 * @property {string | null} userId
 * @property {() => AuthState} load
 * @property {(name: string) => AuthState} setDisplayName
 * @property {(email: string) => SaveContactLabelResult} saveContactLabel
 * @property {() => AuthState} confirmContactLabel
 * @property {() => AuthState} signOut
 */
/**
 * @typedef {object} LiveAuthSession
 * @property {string | null} [userId]
 * @property {string | null} [provider]
 * @property {string | null} [displayName]
 * @property {string | null} [email]
 */
/**
 * @typedef {object} LiveAuthAdapter
 * @property {LiveAuthSession | null} [session]
 * @property {() => AuthState} [load]
 * @property {(name: string) => AuthState} [setDisplayName]
 * @property {(email: string) => SaveContactLabelResult} [saveContactLabel]
 * @property {() => AuthState} [confirmContactLabel]
 * @property {() => AuthState} [signOut]
 */

const GUEST_STATE = /** @type {import("./auth.mjs").AuthState} */ ({
  mode: "guest",
});

const PUBLIC_AUTH_SECRET_PATTERN =
  /^NEXT_PUBLIC_(?:.*(?:AUTH|OAUTH).*(?:SECRET|TOKEN)|EMAIL_SERVER)$/i;

function getDefaultEnv() {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/** @param {unknown} value */
function trimValue(value) {
  if (value === undefined || value === null) return "";
  return String(value).trim();
}

/** @param {unknown} value */
function normalizeOptionalString(value) {
  const trimmed = trimValue(value);
  return trimmed ? trimmed : null;
}

/**
 * True only when `AUTH_ENABLED` is explicitly opted in (`true`, `1`, or `yes`).
 * Unset or `false` keeps browser-local profile mode active.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {boolean}
 */
export function isLiveAuthEnabled(env = getDefaultEnv()) {
  const raw = env?.AUTH_ENABLED;
  if (raw === undefined || raw === null || raw === "") return false;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === "true" || normalized === "1" || normalized === "yes";
}

/**
 * Resolves the active auth adapter mode from environment variables.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {"local" | "live"}
 */
export function resolveAuthMode(env = getDefaultEnv()) {
  return isLiveAuthEnabled(env) ? "live" : "local";
}

/**
 * Finds any non-empty `NEXT_PUBLIC_*` environment keys that would leak auth
 * secrets into client bundles.
 *
 * @param {Record<string, string | undefined>} [env]
 * @returns {string[]}
 */
export function findLeakedPublicAuthSecrets(env = getDefaultEnv()) {
  if (!env || typeof env !== "object") return [];

  const leaked = [];
  for (const [key, value] of Object.entries(env)) {
    if (!PUBLIC_AUTH_SECRET_PATTERN.test(key)) continue;
    if (trimValue(value).length > 0) {
      leaked.push(key);
    }
  }

  return leaked.sort();
}

/**
 * Summarizes live-auth environment readiness without exposing secret values.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function getAuthEnvConfig(env = getDefaultEnv()) {
  const mode = resolveAuthMode(env);
  const enabled = mode === "live";
  const secret = trimValue(env?.AUTH_SECRET);
  const hasSecret = secret.length > 0;

  const googleId = trimValue(env?.AUTH_GOOGLE_ID);
  const googleSecret = trimValue(env?.AUTH_GOOGLE_SECRET);
  const githubId = trimValue(env?.AUTH_GITHUB_ID);
  const githubSecret = trimValue(env?.AUTH_GITHUB_SECRET);

  const googleConfigured = Boolean(googleId && googleSecret);
  const googlePartial = Boolean(googleId) !== Boolean(googleSecret);
  const githubConfigured = Boolean(githubId && githubSecret);
  const githubPartial = Boolean(githubId) !== Boolean(githubSecret);

  /** @type {Array<"google" | "github">} */
  const configuredProviders = [];
  if (googleConfigured) configuredProviders.push("google");
  if (githubConfigured) configuredProviders.push("github");

  const leakedPublicKeys = findLeakedPublicAuthSecrets(env);

  return {
    mode,
    enabled,
    hasSecret,
    secretLength: secret.length,
    providers: {
      google: {
        configured: googleConfigured,
        partial: googlePartial,
        hasId: Boolean(googleId),
        hasSecret: Boolean(googleSecret),
      },
      github: {
        configured: githubConfigured,
        partial: githubPartial,
        hasId: Boolean(githubId),
        hasSecret: Boolean(githubSecret),
      },
    },
    configuredProviders,
    ok:
      hasSecret &&
      configuredProviders.length > 0 &&
      !googlePartial &&
      !githubPartial &&
      leakedPublicKeys.length === 0,
    leakedPublicKeys,
  };
}

/**
 * Derives an `AuthState` snapshot from a server-provided live session object.
 *
 * @param {{ userId?: string | null, provider?: string | null, displayName?: string | null, email?: string | null } | null | undefined} session
 * @returns {import("./auth.mjs").AuthState}
 */
function buildStateFromLiveSession(session) {
  if (!session || typeof session !== "object") {
    return GUEST_STATE;
  }

  const email =
    typeof session.email === "string" && isValidEmail(session.email)
      ? session.email.trim().toLowerCase()
      : undefined;
  const displayName =
    normalizeDisplayName(session.displayName) ??
    (email ? deriveDisplayNameFromEmail(email) : null);

  if (!displayName) {
    return GUEST_STATE;
  }

  return {
    mode: "named",
    displayName,
    ...(email ? { email } : {}),
  };
}

/**
 * Creates the local-safe `auth-port` wrapping browser-local `auth.mjs`
 * state transitions. Accepts either a `Storage` instance, a storage resolver
 * function, or `null` for server-safe guest defaults.
 *
 * @param {Storage | (() => Storage | null | undefined) | null | undefined} [storage]
 * @returns {AuthPort}
 */
export function createLocalAuthPort(storage = null) {
  const resolveStorage = () =>
    typeof storage === "function" ? storage() : storage;

  return {
    mode: /** @type {const} */ ("local"),
    provider: /** @type {string | null} */ (null),
    userId: /** @type {string | null} */ (null),
    load() {
      return loadAuthStateFromStorage(resolveStorage());
    },
    /** @param {string} name */
    setDisplayName(name) {
      return setDisplayNameWithStorage(name, resolveStorage());
    },
    /** @param {string} email */
    saveContactLabel(email) {
      return requestContactLabelWithStorage(email, resolveStorage());
    },
    confirmContactLabel() {
      return confirmContactLabelWithStorage(resolveStorage());
    },
    signOut() {
      return clearAuthStateWithStorage(resolveStorage());
    },
  };
}

/**
 * Creates a live-session `auth-port` backed by a server-hydrated adapter.
 * Never reads browser storage. When no adapter is supplied, it stays safely in
 * guest mode and reports live sign-in as unconfigured.
 *
 * @param {LiveAuthAdapter | null | undefined} [liveAdapter]
 * @returns {AuthPort}
 */
export function createLiveAuthPort(liveAdapter = null) {
  const session = liveAdapter?.session ?? null;
  const loadState = () =>
    typeof liveAdapter?.load === "function"
      ? liveAdapter.load()
      : buildStateFromLiveSession(session);

  return {
    mode: /** @type {const} */ ("live"),
    provider: normalizeOptionalString(session?.provider),
    userId: normalizeOptionalString(session?.userId),
    load() {
      return loadState();
    },
    /** @param {string} name */
    setDisplayName(name) {
      if (typeof liveAdapter?.setDisplayName === "function") {
        return liveAdapter.setDisplayName(name);
      }
      return loadState();
    },
    /** @param {string} email */
    saveContactLabel(email) {
      if (typeof liveAdapter?.saveContactLabel === "function") {
        return liveAdapter.saveContactLabel(email);
      }
      return { ok: false, error: "live_auth_unconfigured" };
    },
    confirmContactLabel() {
      if (typeof liveAdapter?.confirmContactLabel === "function") {
        return liveAdapter.confirmContactLabel();
      }
      return loadState();
    },
    signOut() {
      if (typeof liveAdapter?.signOut === "function") {
        return liveAdapter.signOut();
      }
      return GUEST_STATE;
    },
  };
}

/**
 * Creates an `auth-port` instance for the resolved mode (`local` by default).
 *
 * @param {{
 *   mode?: AuthPortMode,
 *   env?: Record<string, string | undefined>,
 *   storage?: Storage | (() => Storage | null | undefined) | null,
 *   liveAdapter?: LiveAuthAdapter | null,
 * }} [options]
 * @returns {AuthPort}
 */
export function createAuthPort(options = {}) {
  const mode = options.mode ?? resolveAuthMode(options.env);
  if (mode === "live") {
    return createLiveAuthPort(options.liveAdapter ?? null);
  }
  return createLocalAuthPort(options.storage ?? null);
}
