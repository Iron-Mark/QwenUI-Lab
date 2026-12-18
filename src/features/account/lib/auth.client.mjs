import {
  clearAuthState as clearAuthStateWithStorage,
  confirmContactLabel as confirmContactLabelWithStorage,
  getSavedByLabel as getSavedByLabelFromState,
  isSignedIn as isSignedInState,
  loadAuthState as loadAuthStateFromStorage,
  requestContactLabel as requestContactLabelWithStorage,
  setDisplayName as setDisplayNameWithStorage,
} from "./auth.mjs";
import { createLocalAuthPort } from "./auth-port.mjs";

export {
  AUTH_SESSION_KEY,
  GUEST_LABEL,
  deriveDisplayNameFromEmail,
  isValidEmail,
  normalizeDisplayName,
} from "./auth.mjs";

export function createBrowserAuthPort() {
  return createLocalAuthPort(getSessionStorage);
}

export function loadAuthState() {
  return loadAuthStateFromStorage(getSessionStorage());
}

export function clearAuthState() {
  return clearAuthStateWithStorage(getSessionStorage());
}

export function setDisplayName(name) {
  return setDisplayNameWithStorage(name, getSessionStorage());
}

export function requestContactLabel(email) {
  return requestContactLabelWithStorage(email, getSessionStorage());
}

export function confirmContactLabel() {
  return confirmContactLabelWithStorage(getSessionStorage());
}

export function getSavedByLabel(state = loadAuthState()) {
  return getSavedByLabelFromState(state);
}

export function isSignedIn(state = loadAuthState()) {
  return isSignedInState(state);
}

function getSessionStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage ?? null;
  } catch {
    return null;
  }
}
