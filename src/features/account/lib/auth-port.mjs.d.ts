import type { AuthState } from "./auth.mjs";

export type AuthPortMode = "local" | "live";

export type SaveContactLabelResult =
  | { ok: true; state: AuthState }
  | { ok: false; error: string };

export interface AuthPort {
  readonly mode: AuthPortMode;
  readonly provider: string | null;
  readonly userId: string | null;
  load(): AuthState;
  setDisplayName(name: string): AuthState;
  saveContactLabel(email: string): SaveContactLabelResult;
  confirmContactLabel(): AuthState;
  signOut(): AuthState;
}

export interface LiveAuthSession {
  userId?: string | null;
  provider?: string | null;
  displayName?: string | null;
  email?: string | null;
}

export interface LiveAuthAdapter {
  session?: LiveAuthSession | null;
  load?: () => AuthState;
  setDisplayName?: (name: string) => AuthState;
  saveContactLabel?: (email: string) => SaveContactLabelResult;
  confirmContactLabel?: () => AuthState;
  signOut?: () => AuthState;
}

export interface AuthProviderEnvStatus {
  configured: boolean;
  partial: boolean;
  hasId: boolean;
  hasSecret: boolean;
}

export interface AuthEnvConfig {
  mode: AuthPortMode;
  enabled: boolean;
  hasSecret: boolean;
  secretLength: number;
  providers: {
    google: AuthProviderEnvStatus;
    github: AuthProviderEnvStatus;
  };
  configuredProviders: Array<"google" | "github">;
  ok: boolean;
  leakedPublicKeys: string[];
}

export interface CreateAuthPortOptions {
  mode?: AuthPortMode;
  env?: Record<string, string | undefined>;
  storage?: Storage | (() => Storage | null | undefined) | null;
  liveAdapter?: LiveAuthAdapter | null;
}

export const AUTH_PORT_MODES: readonly ["local", "live"];

export function isLiveAuthEnabled(
  env?: Record<string, string | undefined>,
): boolean;

export function resolveAuthMode(
  env?: Record<string, string | undefined>,
): AuthPortMode;

export function findLeakedPublicAuthSecrets(
  env?: Record<string, string | undefined>,
): string[];

export function getAuthEnvConfig(
  env?: Record<string, string | undefined>,
): AuthEnvConfig;

export function createLocalAuthPort(
  storage?: Storage | (() => Storage | null | undefined) | null,
): AuthPort;

export function createLiveAuthPort(
  liveAdapter?: LiveAuthAdapter | null,
): AuthPort;

export function createAuthPort(options?: CreateAuthPortOptions): AuthPort;
