import { buildUiFlowArtifact } from "./ui-flow.mjs";
import { REMOTE_ANALYSIS_COPY } from "./analysis-copy.mjs";
import {
  canUseLiveQwen,
  getQwenConfig,
  isLiveQwenAnalysisEnabled,
} from "../../../lib/qwen-config.mjs";
import {
  canUsePanDev,
  getPanDevConfig,
  PANDEV_MODEL,
} from "../../../lib/pandev-config.mjs";

export {
  canUseLiveQwen,
  DEFAULT_QWEN_BASE_URL,
  DEFAULT_QWEN_MODEL,
  getQwenConfig,
  isLiveQwenAnalysisEnabled,
} from "../../../lib/qwen-config.mjs";

export {
  canUsePanDev,
  DEFAULT_PANDEV_BASE_URL,
  getPanDevConfig,
  PANDEV_MODEL,
} from "../../../lib/pandev-config.mjs";

export const PANDEV_TEXT_CONTEXT_NOTE =
  "Screenshot vision was unavailable; analysis used text context via PanDev.";

export function buildAnalyzeHealthResponse(env = process.env) {
  const config = getQwenConfig(env);
  const liveAnalysisEnabled = canUseLiveQwen(env);

  if (liveAnalysisEnabled) {
    return {
      ok: true,
      provider: "qwen",
      hasApiKey: config.ok,
      liveAnalysisEnabled: true,
      model: config.model,
      baseUrl: config.baseUrl,
    };
  }

  const pandevConfig = getPanDevConfig(env);
  if (pandevConfig.ok) {
    return {
      ok: true,
      provider: "pandev",
      hasApiKey: true,
      liveAnalysisEnabled: true,
      model: pandevConfig.model,
      baseUrl: pandevConfig.baseUrl,
    };
  }

  return {
    ok: true,
    provider: "demo",
    hasApiKey: config.ok,
    liveAnalysisEnabled: false,
    model: null,
    baseUrl: null,
  };
}

export function buildLocalAnalyzeResponse({ fileName, fileType, fileSize }) {
  return {
    ok: true,
    sampleRun: true,
    demo: true,
    artifact: buildUiFlowArtifact(
      { name: fileName, type: fileType, size: fileSize },
      { modeLabel: "Ready to analyze" },
    ),
    provider: { model: "demo" },
  };
}

export function buildQwenVisionRequest({
  imageDataUrl,
  fileName,
  fileType,
  fileSize,
  model,
}) {
  return {
    model,
    messages: [
      {
        role: "system",
        content:
          "You analyze UI screenshots and return compact JSON only. Do not include markdown outside the JSON.",
      },
      {
        role: "user",
        content: [
          {
            type: "text",
            text: [
              "Analyze this UI screenshot and produce a React/Tailwind component scaffold plan.",
              `File name: ${fileName}`,
              `File type: ${fileType}`,
              `File size: ${fileSize} bytes`,
              "Return JSON with keys: summary, plan, generatedCode, previewStats.",
              "plan must be an array of {title, body}.",
              "previewStats must be an array of {label, value}.",
              "generatedCode must be concrete starter TSX, not a sample-run note.",
              "generatedCode should prefer shadcn-style primitives from @/components/ui: Card, Button, Input, Badge, Tabs, Dialog, Select, Table when those match the screenshot.",
              "generatedCode should export a default top-level component plus small named subcomponents for repeated sections.",
              "Use semantic landmarks, visible labels, accessible button names, responsive Tailwind grids, and clearly named starter data constants that can be replaced with app data.",
              "Avoid app-specific sample-run imports unless they are included in generatedCode. Do not leave instruction-only placeholders as the main output.",
            ].join("\n"),
          },
          {
            type: "image_url",
            image_url: {
              url: imageDataUrl,
            },
          },
        ],
      },
    ],
    temperature: 0.2,
  };
}

function stripImagePayloads(value, maxLength = 2000) {
  if (typeof value !== "string") return "";
  return value
    .replace(/data:image\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+/gi, "[image omitted]")
    .replace(/data:image\/[^\s"'`<>]+/gi, "[image omitted]")
    .trim()
    .slice(0, maxLength);
}

/**
 * Build a strictly text-only OpenAI-compatible request for PanDev.
 * Never includes image_url, imageDataUrl, or base64 image payloads.
 */
export function buildPanDevTextRequest({
  fileName,
  fileType,
  fileSize,
  width,
  height,
  prompt,
  targetUrl,
  pageTitle,
  designBrief,
  componentBrief,
  framework,
  stack,
}) {
  const contextLines = [
    "Produce a React/Tailwind component draft plan from the non-image UI context below.",
    "Screenshot image vision is unavailable in this mode; infer a practical, accessible layout and component structure from the provided metadata and brief.",
    `File name: ${stripImagePayloads(String(fileName || "uploaded-screenshot"), 300)}`,
    `File type: ${stripImagePayloads(String(fileType || "unknown"), 100)}`,
    `File size: ${Number.isFinite(fileSize) ? fileSize : 0} bytes`,
  ];

  if (Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    contextLines.push(`Viewport/frame dimensions: ${Math.round(width)}x${Math.round(height)}px`);
  }

  const optionalLines = [
    ["User prompt", stripImagePayloads(prompt, 2000)],
    ["Target URL", stripImagePayloads(targetUrl, 500)],
    ["Page title", stripImagePayloads(pageTitle, 300)],
    ["Design brief", stripImagePayloads(designBrief, 2000)],
    ["Component brief", stripImagePayloads(componentBrief, 2000)],
    ["Framework", stripImagePayloads(framework, 200)],
    ["Stack", stripImagePayloads(stack, 200)],
  ];

  for (const [label, val] of optionalLines) {
    if (val) {
      contextLines.push(`${label}: ${val}`);
    }
  }

  contextLines.push(
    "Return JSON with keys: summary, plan, generatedCode, previewStats.",
    "plan must be an array of {title, body}.",
    "previewStats must be an array of {label, value}.",
    "generatedCode must be concrete TSX using React and Tailwind CSS.",
    "generatedCode should prefer shadcn-style primitives from @/components/ui: Card, Button, Input, Badge, Tabs, Dialog, Select, Table when appropriate.",
    "generatedCode should export a default top-level component plus small named subcomponents for repeated sections.",
    "Use semantic landmarks, visible labels, accessible button names, responsive Tailwind grids, and clearly named starter data constants that can be replaced with app data.",
    "Avoid app-specific sample-run imports unless they are included in generatedCode.",
  );

  return {
    model: PANDEV_MODEL,
    chat_template_kwargs: { enable_thinking: false },
    messages: [
      {
        role: "system",
        content:
          "You analyze UI design briefs and file metadata without image vision and return compact JSON only. Do not include markdown outside the JSON.",
      },
      {
        role: "user",
        content: contextLines.join("\n"),
      },
    ],
    temperature: 0.2,
  };
}

export function extractPanDevText(payload) {
  const message = payload?.choices?.[0]?.message;
  const content = message?.content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .join("\n");
  }

  return typeof content === "string" ? content : "";
}

export async function analyzeUiTextWithPanDev({
  fileName,
  fileType,
  fileSize,
  width,
  height,
  prompt,
  targetUrl,
  pageTitle,
  designBrief,
  componentBrief,
  framework,
  stack,
  env = process.env,
  fetchFn = fetch,
}) {
  const pandevConfig = getPanDevConfig(env);

  if (!pandevConfig.ok) {
    return {
      ok: false,
      status: 503,
      code: "missing_pandev_api_key",
      message: REMOTE_ANALYSIS_COPY.notConfigured,
    };
  }

  const endpoint = `${pandevConfig.baseUrl.replace(/\/$/, "")}/chat/completions`;
  const requestBody = buildPanDevTextRequest({
    fileName,
    fileType,
    fileSize,
    width,
    height,
    prompt,
    targetUrl,
    pageTitle,
    designBrief,
    componentBrief,
    framework,
    stack,
  });

  let response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${pandevConfig.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(requestBody),
    });
  } catch (error) {
    return {
      ok: false,
      status: 503,
      code: "pandev_network_error",
      message:
        error?.name === "AbortError"
          ? REMOTE_ANALYSIS_COPY.timedOut
          : REMOTE_ANALYSIS_COPY.unreachable,
    };
  }

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      code: "pandev_request_failed",
      message: REMOTE_ANALYSIS_COPY.requestFailed,
    };
  }

  const modelText = extractPanDevText(payload);

  if (!modelText.trim()) {
    return {
      ok: false,
      status: 502,
      code: "empty_pandev_response",
      message: REMOTE_ANALYSIS_COPY.emptyResponse,
    };
  }

  try {
    const analysis = parseQwenAnalysisText(modelText);
    const trimmedSummary = analysis.summary.trim();
    const summaryWithNotice = trimmedSummary
      ? trimmedSummary.includes(PANDEV_TEXT_CONTEXT_NOTE)
        ? trimmedSummary
        : `${trimmedSummary} (${PANDEV_TEXT_CONTEXT_NOTE})`
      : PANDEV_TEXT_CONTEXT_NOTE;

    return {
      ok: true,
      artifact: buildUiFlowArtifact(
        {
          name: fileName,
          type: fileType,
          size: fileSize,
          width,
          height,
        },
        {
          plan: analysis.plan,
          generatedCode: analysis.generatedCode,
          previewStats: analysis.previewStats,
          modeLabel: REMOTE_ANALYSIS_COPY.readyForReview,
          summary: summaryWithNotice,
        },
      ),
      provider: {
        name: "pandev",
        model: PANDEV_MODEL,
        baseUrl: pandevConfig.baseUrl,
        mode: "text-context",
        visionAvailable: false,
        fallback: true,
        note: PANDEV_TEXT_CONTEXT_NOTE,
      },
    };
  } catch {
    return {
      ok: false,
      status: 502,
      code: "invalid_pandev_json",
      message: REMOTE_ANALYSIS_COPY.unreadableResponse,
      rawText: modelText,
    };
  }
}

export function parseQwenAnalysisText(text) {
  const trimmed = String(text || "").trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const parsed = JSON.parse(unfenced);

  return normalizeQwenAnalysis(parsed);
}

export async function analyzeUiImageWithQwen({
  imageDataUrl,
  fileName,
  fileType,
  fileSize,
  width,
  height,
  prompt,
  targetUrl,
  pageTitle,
  designBrief,
  componentBrief,
  framework,
  stack,
  env = process.env,
  fetchFn = fetch,
}) {
  const config = getQwenConfig(env);
  const pandevAvailable = canUsePanDev(env);

  async function tryPanDevOrLocalFallback(primaryError) {
    if (!pandevAvailable) {
      return primaryError;
    }

    const pandevResult = await analyzeUiTextWithPanDev({
      fileName,
      fileType,
      fileSize,
      width,
      height,
      prompt,
      targetUrl,
      pageTitle,
      designBrief,
      componentBrief,
      framework,
      stack,
      env,
      fetchFn,
    });

    if (pandevResult.ok) {
      return pandevResult;
    }

    return buildLocalAnalyzeResponse({ fileName, fileType, fileSize });
  }

  if (!config.ok) {
    return tryPanDevOrLocalFallback({
      ok: false,
      status: 503,
      code: "missing_qwen_api_key",
      message: REMOTE_ANALYSIS_COPY.notConfigured,
    });
  }

  if (!isLiveQwenAnalysisEnabled(env)) {
    if (pandevAvailable) {
      return tryPanDevOrLocalFallback(
        buildLocalAnalyzeResponse({ fileName, fileType, fileSize }),
      );
    }
    return buildLocalAnalyzeResponse({ fileName, fileType, fileSize });
  }

  const endpoint = `${config.baseUrl.replace(/\/$/, "")}/chat/completions`;

  let response;
  try {
    response = await fetchFn(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(
        buildQwenVisionRequest({
          imageDataUrl,
          fileName,
          fileType,
          fileSize,
          model: config.model,
        }),
      ),
    });
  } catch (error) {
    return tryPanDevOrLocalFallback({
      ok: false,
      status: 503,
      code: "qwen_network_error",
      message:
        error?.name === "AbortError"
          ? REMOTE_ANALYSIS_COPY.timedOut
          : REMOTE_ANALYSIS_COPY.unreachable,
    });
  }

  const payload = await response.json().catch(() => ({}));

  if (!response.ok) {
    return tryPanDevOrLocalFallback({
      ok: false,
      status: response.status,
      code: "qwen_request_failed",
      message: REMOTE_ANALYSIS_COPY.requestFailed,
    });
  }

  const modelText = extractQwenText(payload);

  if (!modelText.trim()) {
    return tryPanDevOrLocalFallback({
      ok: false,
      status: 502,
      code: "empty_qwen_response",
      message: REMOTE_ANALYSIS_COPY.emptyResponse,
    });
  }

  try {
    const analysis = parseQwenAnalysisText(modelText);
    return {
      ok: true,
      artifact: buildUiFlowArtifact(
        {
          name: fileName,
          type: fileType,
          size: fileSize,
          width,
          height,
        },
        {
          plan: analysis.plan,
          generatedCode: analysis.generatedCode,
          previewStats: analysis.previewStats,
          modeLabel: REMOTE_ANALYSIS_COPY.readyForReview,
          summary: analysis.summary,
        },
      ),
      provider: {
        model: payload.model || config.model,
        baseUrl: config.baseUrl,
      },
    };
  } catch {
    return tryPanDevOrLocalFallback({
      ok: false,
      status: 502,
      code: "invalid_qwen_json",
      message: REMOTE_ANALYSIS_COPY.unreadableResponse,
      rawText: modelText,
    });
  }
}

function extractQwenText(payload) {
  const content = payload?.choices?.[0]?.message?.content;

  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part.text === "string") return part.text;
        return "";
      })
      .join("\n");
  }

  return typeof content === "string" ? content : "";
}

function normalizeQwenAnalysis(value) {
  return {
    summary: typeof value?.summary === "string" ? value.summary : "",
    plan: normalizeCards(value?.plan),
    generatedCode:
      typeof value?.generatedCode === "string"
        ? value.generatedCode
        : "export function DashboardStarter() { return null; }",
    previewStats: normalizeCards(value?.previewStats),
  };
}

function normalizeCards(value) {
  if (!Array.isArray(value)) return [];

  return value
    .map((item) => ({
      title: String(item?.title || item?.label || "Item"),
      body: String(item?.body || item?.value || ""),
      label: String(item?.label || item?.title || "Item"),
      value: String(item?.value || item?.body || ""),
    }))
    .filter((item) => item.body || item.value);
}
