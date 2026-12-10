"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  createBrowserAuthPort,
  GUEST_LABEL,
  getSavedByLabel,
  isSignedIn,
} from "../lib/auth.client.mjs";

export type { AuthMode, AuthState } from "../lib/auth.mjs";
export type { AuthPort, AuthPortMode } from "../lib/auth-port.mjs";
import type { AuthState } from "../lib/auth.mjs";
import type { AuthPort, AuthPortMode } from "../lib/auth-port.mjs";

interface AuthContextValue {
  auth: AuthState;
  authMode: AuthPortMode;
  provider: string | null;
  userId: string | null;
  guestLabel: string;
  savedByLabel: string;
  signedIn: boolean;
  setDisplayName: (name: string) => AuthState;
  saveContactLabel: (email: string) => { ok: true } | { ok: false; error: string };
  confirmContactLabel: () => AuthState;
  signOut: () => AuthState;
}

interface AuthProviderProps {
  children: ReactNode;
  port?: AuthPort;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children, port }: AuthProviderProps) {
  const authPort = useMemo(() => port ?? createBrowserAuthPort(), [port]);
  const [auth, setAuth] = useState<AuthState>(() => authPort.load());

  const setDisplayName = useCallback(
    (name: string) => {
      const next = authPort.setDisplayName(name);
      setAuth(next);
      return next;
    },
    [authPort],
  );

  const saveContactLabel = useCallback(
    (email: string) => {
      const result = authPort.saveContactLabel(email);
      if (result.ok) {
        setAuth(result.state);
        return { ok: true as const };
      }
      return { ok: false as const, error: result.error };
    },
    [authPort],
  );

  const confirmContactLabel = useCallback(() => {
    const next = authPort.confirmContactLabel();
    setAuth(next);
    return next;
  }, [authPort]);

  const signOut = useCallback(() => {
    const next = authPort.signOut();
    setAuth(next);
    return next;
  }, [authPort]);

  const value = useMemo<AuthContextValue>(
    () => ({
      auth,
      authMode: authPort.mode,
      provider: authPort.provider,
      userId: authPort.userId,
      guestLabel: GUEST_LABEL,
      savedByLabel: getSavedByLabel(auth),
      signedIn: isSignedIn(auth),
      setDisplayName,
      saveContactLabel,
      confirmContactLabel,
      signOut,
    }),
    [
      auth,
      authPort.mode,
      authPort.provider,
      authPort.userId,
      confirmContactLabel,
      saveContactLabel,
      setDisplayName,
      signOut,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
