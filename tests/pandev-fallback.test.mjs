import test from "node:test";
import assert from "node:assert/strict";

import {
  analyzeUiImageWithQwen,
  analyzeUiTextWithPanDev,
  buildAnalyzeHealthResponse,
  buildPanDevTextRequest,
  canUsePanDev,
  DEFAULT_PANDEV_BASE_URL,
  extractPanDevText,
  getPanDevConfig,
  PANDEV_MODEL,
  PANDEV_TEXT_CONTEXT_NOTE,
} from "../src/features/analysis/lib/qwen-analyze.mjs";
import { normalizeAnalyzeRequestBody } from "../src/features/analysis/lib/analyze-request-validation.mjs";
import { handleAnalyzeUiPost } from "../src/features/analysis/lib/analyze-ui-api.mjs";
import { resetAnalyzeUiRateLimitStore } from "../src/features/analysis/lib/analyze-ui-rate-limit.mjs";
import { resolveAnalyzeOutcome } from "../src/features/analysis/lib/analyze-outcome.mjs";
import { REMOTE_ANALYSIS_COPY } from "../src/features/analysis/lib/analysis-copy.mjs";

const sampleFile = {
  name: "billing-dashboard.png",
  type: "image/png",
  size: 184320,
};

const sampleImageDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRX0AAAAASUVORK5CYII=";

const validModelAnalysis = {
  summary: "Billing overview with metric cards and invoice table.",
  plan: [
    {
      title: "KPI header",
      body: "Render a responsive 4-column metric grid using Card and Badge.",
    },
    {
      title: "Invoice ledger",
      body: "Render recent invoices in a semantic Table with status filters.",
    },
  ],
  generatedCode: `import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function BillingOverview() {
  return (
    <main aria-label="Billing overview">
      <Card>
        <CardHeader>
          <CardTitle>Monthly recurring revenue</CardTitle>
        </CardHeader>
        <CardContent>$42,800</CardContent>
      </Card>
    </main>
  );
}`,
  previewStats: [
    { label: "Sections", value: "2" },
    { label: "Components", value: "4" },
  ],
};

function pandevJsonResponse(analysis = validModelAnalysis, extraMessage = {}) {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-pandev-test",
      model: "auto",
      choices: [
        {
          message: {
            role: "assistant",
            reasoning_content: "NOT VALID JSON { internal chain of thought }",
            content: JSON.stringify(analysis),
            ...extraMessage,
          },
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

function qwenJsonResponse(analysis = validModelAnalysis) {
  return new Response(
    JSON.stringify({
      id: "chatcmpl-qwen-test",
      model: "qwen3-vl-plus",
      choices: [
        {
          message: {
            role: "assistant",
            content: JSON.stringify(analysis),
          },
        },
      ],
    }),
    { status: 200, headers: { "Content-Type": "application/json" } },
  );
}

test("getPanDevConfig uses default base URL, enforces model auto, and stays server-only", () => {
  assert.deepEqual(getPanDevConfig({}), {
    ok: false,
    missing: "PANDEV_API_KEY",
  });
  assert.equal(canUsePanDev({}), false);

  const defaultCfg = getPanDevConfig({ PANDEV_API_KEY: "pd-test-key" });
  assert.deepEqual(defaultCfg, {
    ok: true,
    apiKey: "pd-test-key",
    baseUrl: DEFAULT_PANDEV_BASE_URL,
    model: "auto",
  });
  assert.equal(PANDEV_MODEL, "auto");
  assert.equal(canUsePanDev({ PANDEV_API_KEY: "pd-test-key" }), true);

  const customCfg = getPanDevConfig({
    PANDEV_API_KEY: "pd-test-key",
    PANDEV_API_BASE: "https://custom-router.example/v1",
  });
  assert.equal(customCfg.baseUrl, "https://custom-router.example/v1");
  assert.equal(customCfg.model, "auto");
});

test("buildPanDevTextRequest enforces model auto, disables thinking, and never sends image_url or data:image", () => {
  const req = buildPanDevTextRequest({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    width: 1440,
    height: 900,
    prompt: `Build a billing page ${sampleImageDataUrl}`,
    targetUrl: "https://app.example.com/billing",
    pageTitle: "Billing Console",
    designBrief: "Clean SaaS layout with top KPIs and invoices table",
    componentBrief: "Use shadcn Card and Table primitives",
    framework: "Next.js App Router",
    stack: "React 19 + Tailwind CSS v4",
  });

  assert.equal(req.model, "auto");
  assert.deepEqual(req.chat_template_kwargs, { enable_thinking: false });
  assert.equal(req.messages.length, 2);
  assert.equal(typeof req.messages[0].content, "string");
  assert.equal(typeof req.messages[1].content, "string");

  const serialized = JSON.stringify(req);
  assert.doesNotMatch(serialized, /image_url/i);
  assert.doesNotMatch(serialized, /data:image\//i);
  assert.doesNotMatch(serialized, /iVBORw0KGgo/);
  assert.match(serialized, /billing-dashboard\.png/);
  assert.match(serialized, /1440x900px/);
  assert.match(serialized, /https:\/\/app\.example\.com\/billing/);
  assert.match(serialized, /Billing Console/);
  assert.match(serialized, /Clean SaaS layout/);
  assert.match(serialized, /Next\.js App Router/);
  assert.match(serialized, /React 19 \+ Tailwind CSS v4/);
});

test("extractPanDevText reads choices[0].message.content and ignores reasoning_content", () => {
  assert.equal(
    extractPanDevText({
      choices: [
        {
          message: {
            reasoning_content: '{"summary":"should be ignored"}',
            content: '{"summary":"real content"}',
          },
        },
      ],
    }),
    '{"summary":"real content"}',
  );

  assert.equal(
    extractPanDevText({
      choices: [
        {
          message: {
            reasoning_content: '{"summary":"only reasoning"}',
            content: "",
          },
        },
      ],
    }),
    "",
  );
});

test("Qwen VL takes primary precedence when both Qwen live and PanDev are configured", async () => {
  const calls = [];

  const result = await analyzeUiImageWithQwen({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    env: {
      DASHSCOPE_API_KEY: "qwen-primary-key",
      QWEN_LIVE_ANALYSIS: "true",
      QWEN_BASE_URL: "https://qwen.example.test/v1",
      QWEN_MODEL: "qwen3-vl-plus",
      PANDEV_API_KEY: "pandev-fallback-key",
      PANDEV_API_BASE: "https://pandev.example.test/v1",
    },
    fetchFn: async (url, init) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body || "{}")) });
      return qwenJsonResponse();
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://qwen.example.test/v1/chat/completions");
  assert.equal(calls[0].body.model, "qwen3-vl-plus");
  assert.ok(JSON.stringify(calls[0].body).includes("image_url"));

  assert.equal(result.ok, true);
  assert.equal(result.provider.model, "qwen3-vl-plus");
  assert.equal(result.provider.baseUrl, "https://qwen.example.test/v1");
  assert.equal(result.provider.visionAvailable, undefined);
});

test("falls back to PanDev text-only LLM when Qwen API key is missing", async () => {
  const calls = [];

  const result = await analyzeUiImageWithQwen({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    prompt: "Create a billing overview page",
    framework: "Next.js",
    env: {
      PANDEV_API_KEY: "pandev-secret-key",
    },
    fetchFn: async (url, init) => {
      const rawBody = String(init?.body || "");
      calls.push({
        url: String(url),
        auth: init?.headers?.Authorization,
        rawBody,
        body: JSON.parse(rawBody),
      });
      return pandevJsonResponse();
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${DEFAULT_PANDEV_BASE_URL}/chat/completions`);
  assert.equal(calls[0].auth, "Bearer pandev-secret-key");
  assert.equal(calls[0].body.model, "auto");
  assert.deepEqual(calls[0].body.chat_template_kwargs, { enable_thinking: false });
  assert.doesNotMatch(calls[0].rawBody, /image_url/i);
  assert.doesNotMatch(calls[0].rawBody, /data:image\//i);
  assert.doesNotMatch(calls[0].rawBody, /iVBORw0KGgo/);

  assert.equal(result.ok, true);
  assert.equal(result.provider.name, "pandev");
  assert.equal(result.provider.model, "auto");
  assert.equal(result.provider.mode, "text-context");
  assert.equal(result.provider.visionAvailable, false);
  assert.equal(result.provider.fallback, true);
  assert.equal(result.provider.note, PANDEV_TEXT_CONTEXT_NOTE);

  assert.equal(result.artifact.file.name, sampleFile.name);
  assert.equal(result.artifact.modeLabel, REMOTE_ANALYSIS_COPY.readyForReview);
  assert.ok(result.artifact.summary.includes(PANDEV_TEXT_CONTEXT_NOTE));
  assert.equal(result.artifact.plan.length, 2);
  assert.equal(result.artifact.previewStats.length, 2);
  assert.match(result.artifact.generatedCode, /BillingOverview/);
  assert.ok(Array.isArray(result.artifact.steps) && result.artifact.steps.length > 0);
});

test("falls back to PanDev text-only LLM when Qwen VL request fails", async () => {
  const calls = [];

  const result = await analyzeUiImageWithQwen({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    designBrief: "Executive revenue dashboard",
    env: {
      DASHSCOPE_API_KEY: "qwen-key",
      QWEN_LIVE_ANALYSIS: "true",
      QWEN_BASE_URL: "https://qwen.example.test/v1",
      PANDEV_API_KEY: "pandev-key",
      PANDEV_API_BASE: "https://pandev.example.test/v1",
    },
    fetchFn: async (url, init) => {
      const target = String(url);
      const rawBody = String(init?.body || "");
      calls.push({ url: target, rawBody, body: JSON.parse(rawBody) });

      if (new URL(target).hostname === "qwen.example.test") {
        return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), {
          status: 429,
        });
      }
      return pandevJsonResponse();
    },
  });

  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://qwen.example.test/v1/chat/completions");
  assert.ok(calls[0].rawBody.includes("image_url"));

  assert.equal(calls[1].url, "https://pandev.example.test/v1/chat/completions");
  assert.equal(calls[1].body.model, "auto");
  assert.deepEqual(calls[1].body.chat_template_kwargs, { enable_thinking: false });
  assert.doesNotMatch(calls[1].rawBody, /image_url/i);
  assert.doesNotMatch(calls[1].rawBody, /data:image\//i);

  assert.equal(result.ok, true);
  assert.equal(result.provider.name, "pandev");
  assert.equal(result.provider.visionAvailable, false);
  assert.match(result.artifact.generatedCode, /BillingOverview/);
});

test("falls back to demo scaffold when Qwen is missing/failing and PanDev also fails", async () => {
  const missingQwenAndFailingPanDev = await analyzeUiImageWithQwen({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    env: {
      PANDEV_API_KEY: "pandev-key",
    },
    fetchFn: async () => new Response("upstream down", { status: 503 }),
  });

  assert.equal(missingQwenAndFailingPanDev.ok, true);
  assert.equal(missingQwenAndFailingPanDev.demo, true);
  assert.equal(missingQwenAndFailingPanDev.sampleRun, true);
  assert.equal(missingQwenAndFailingPanDev.provider.model, "demo");
  assert.equal(missingQwenAndFailingPanDev.artifact.file.name, sampleFile.name);

  const failingBoth = await analyzeUiImageWithQwen({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    env: {
      DASHSCOPE_API_KEY: "qwen-key",
      QWEN_LIVE_ANALYSIS: "true",
      PANDEV_API_KEY: "pandev-key",
    },
    fetchFn: async () => {
      throw new TypeError("network down");
    },
  });

  assert.equal(failingBoth.ok, true);
  assert.equal(failingBoth.demo, true);
  assert.equal(failingBoth.sampleRun, true);
  assert.equal(failingBoth.provider.model, "demo");
});

test("analyzeUiTextWithPanDev reports structured errors when called directly without key or on invalid JSON", async () => {
  const missing = await analyzeUiTextWithPanDev({
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    env: {},
  });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, "missing_pandev_api_key");

  const invalid = await analyzeUiTextWithPanDev({
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    env: { PANDEV_API_KEY: "pandev-key" },
    fetchFn: async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: "not-valid-json", reasoning_content: "{}" } }],
        }),
        { status: 200 },
      ),
  });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, "invalid_pandev_json");
});

test("buildAnalyzeHealthResponse reflects Qwen precedence, PanDev fallback, and demo default", () => {
  const both = buildAnalyzeHealthResponse({
    DASHSCOPE_API_KEY: "qwen-key",
    QWEN_LIVE_ANALYSIS: "true",
    PANDEV_API_KEY: "pandev-key",
  });
  assert.equal(both.provider, "qwen");
  assert.equal(both.liveAnalysisEnabled, true);

  const pandevOnly = buildAnalyzeHealthResponse({
    PANDEV_API_KEY: "pandev-key",
  });
  assert.deepEqual(pandevOnly, {
    ok: true,
    provider: "pandev",
    hasApiKey: true,
    liveAnalysisEnabled: true,
    model: "auto",
    baseUrl: DEFAULT_PANDEV_BASE_URL,
  });

  const neither = buildAnalyzeHealthResponse({});
  assert.deepEqual(neither, {
    ok: true,
    provider: "demo",
    hasApiKey: false,
    liveAnalysisEnabled: false,
    model: null,
    baseUrl: null,
  });
});

test("normalizeAnalyzeRequestBody preserves optional non-image context fields", () => {
  const normalized = normalizeAnalyzeRequestBody({
    imageDataUrl: sampleImageDataUrl,
    fileName: sampleFile.name,
    fileType: sampleFile.type,
    fileSize: sampleFile.size,
    width: 1280,
    height: 720,
    prompt: "  Design a billing portal  ",
    targetUrl: "https://example.com/billing",
    framework: "Next.js",
  });

  assert.equal(normalized.ok, true);
  assert.equal(normalized.data.width, 1280);
  assert.equal(normalized.data.height, 720);
  assert.equal(normalized.data.prompt, "Design a billing portal");
  assert.equal(normalized.data.targetUrl, "https://example.com/billing");
  assert.equal(normalized.data.framework, "Next.js");
});

test("resolveAnalyzeOutcome surfaces vision-unavailable note from PanDev metadata", () => {
  const outcome = resolveAnalyzeOutcome({
    file: sampleFile,
    responseOk: true,
    payload: {
      ok: true,
      artifact: { file: { name: sampleFile.name }, modeLabel: REMOTE_ANALYSIS_COPY.readyForReview },
      provider: {
        name: "pandev",
        model: "auto",
        mode: "text-context",
        visionAvailable: false,
        note: PANDEV_TEXT_CONTEXT_NOTE,
      },
    },
  });

  assert.equal(outcome.providerState, "qwen");
  assert.equal(outcome.detail, PANDEV_TEXT_CONTEXT_NOTE);
  assert.equal(outcome.sampleRun, false);
});

test("handleAnalyzeUiPost enforces rate limiting when PanDev fallback is configured", async () => {
  const previousEnv = {
    DASHSCOPE_API_KEY: process.env.DASHSCOPE_API_KEY,
    QWEN_LIVE_ANALYSIS: process.env.QWEN_LIVE_ANALYSIS,
    PANDEV_API_KEY: process.env.PANDEV_API_KEY,
    ANALYZE_UI_RATE_LIMIT_MAX: process.env.ANALYZE_UI_RATE_LIMIT_MAX,
  };

  delete process.env.DASHSCOPE_API_KEY;
  delete process.env.QWEN_LIVE_ANALYSIS;
  process.env.PANDEV_API_KEY = "pandev-rate-limit-test-key";
  process.env.ANALYZE_UI_RATE_LIMIT_MAX = "1";
  resetAnalyzeUiRateLimitStore();

  try {
    const headers = {
      "Content-Type": "application/json",
      "x-forwarded-for": "198.51.100.42",
    };

    const first = await handleAnalyzeUiPost(
      new Request("https://example.test/api/analyze-ui", {
        method: "POST",
        headers,
        body: "{",
      }),
    );
    assert.equal(first.status, 400);

    const second = await handleAnalyzeUiPost(
      new Request("https://example.test/api/analyze-ui", {
        method: "POST",
        headers,
        body: "{",
      }),
    );
    assert.equal(second.status, 429);
    const payload = await second.json();
    assert.equal(payload.code, "rate_limit_exceeded");
  } finally {
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    resetAnalyzeUiRateLimitStore();
  }
});
