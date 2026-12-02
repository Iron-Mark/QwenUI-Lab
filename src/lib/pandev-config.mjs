export const DEFAULT_PANDEV_BASE_URL = "https://llmrouter.boyemma.com/v1";
export const PANDEV_MODEL = "auto";

/** Server-only PanDev text LLM configuration. Never expose PANDEV_API_KEY to the client. */
export function getPanDevConfig(env = process.env) {
  const apiKey =
    typeof env?.PANDEV_API_KEY === "string" ? env.PANDEV_API_KEY.trim() : "";

  if (!apiKey) {
    return {
      ok: false,
      missing: "PANDEV_API_KEY",
    };
  }

  const rawBase =
    typeof env?.PANDEV_API_BASE === "string" ? env.PANDEV_API_BASE.trim() : "";

  return {
    ok: true,
    apiKey,
    baseUrl: rawBase || DEFAULT_PANDEV_BASE_URL,
    model: PANDEV_MODEL,
  };
}

/** True when server-side PanDev text-only fallback credentials are configured. */
export function canUsePanDev(env = process.env) {
  return getPanDevConfig(env).ok;
}
