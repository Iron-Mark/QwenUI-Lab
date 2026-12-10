import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

function runDeployEnv(args = [], env = {}) {
  return spawnSync(process.execPath, ["scripts/validate-deploy-env.mjs", ...args], {
    cwd: process.cwd(),
    env: {
      PATH: process.env.PATH,
      SystemRoot: process.env.SystemRoot,
      ...env,
    },
    encoding: "utf8",
  });
}

test("deploy env validator accepts local-analysis target aliases", () => {
  for (const target of ["local", "local-analysis", "demo"]) {
    const result = runDeployEnv([`--target=${target}`]);

    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Deploy env validation target: local-analysis/);
    assert.match(result.stdout, /Deploy env validation passed/);
  }
});

test("deploy env local target blocks accidental live analysis", () => {
  const result = runDeployEnv(["--target=local"], {
    QWEN_LIVE_ANALYSIS: "true",
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /forbids live upstream calls/);
});

test("deploy env validator keeps live target strict", () => {
  const result = runDeployEnv(["--target=live"]);

  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires QWEN_LIVE_ANALYSIS=true/);
  assert.match(result.stderr, /requires DASHSCOPE_API_KEY/);
});

test("deploy env validator fails closed on any non-empty client-exposed API key", () => {
  const pandevLeak = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_PANDEV_API_KEY: "fake-sk-test-123",
  });
  assert.equal(pandevLeak.status, 1);
  assert.match(pandevLeak.stderr, /NEXT_PUBLIC_PANDEV_API_KEY must never be set/);

  const qwenLeak = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_QWEN_API_KEY: "fake-qwen-key-456",
  });
  assert.equal(qwenLeak.status, 1);
  assert.match(qwenLeak.stderr, /NEXT_PUBLIC_QWEN_API_KEY must never be set/);

  const clean = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_PANDEV_API_KEY: "   ",
    NEXT_PUBLIC_QWEN_API_KEY: "",
  });
  assert.equal(clean.status, 0, clean.stderr);
  assert.match(clean.stdout, /Deploy env validation passed/);
});

test("deploy env validator keeps AUTH_ENABLED local-safe by default", () => {
  const unset = runDeployEnv(["--target=local"]);
  assert.equal(unset.status, 0, unset.stderr);
  assert.match(unset.stdout, /- Auth mode: local/);
  assert.match(unset.stdout, /- Live auth enabled: no/);

  const explicitFalse = runDeployEnv(["--target=local"], {
    AUTH_ENABLED: "false",
  });
  assert.equal(explicitFalse.status, 0, explicitFalse.stderr);
  assert.match(explicitFalse.stdout, /- Auth mode: local/);
  assert.match(explicitFalse.stdout, /Deploy env validation passed/);

  const liveWithoutAuth = runDeployEnv(["--target=live"], {
    QWEN_LIVE_ANALYSIS: "true",
    DASHSCOPE_API_KEY: "test-key",
    QWEN_MODEL: "qwen3-vl-plus",
  });
  assert.equal(liveWithoutAuth.status, 0, liveWithoutAuth.stderr);
  assert.match(liveWithoutAuth.stdout, /- Auth mode: local/);
});

test("deploy env validator enforces AUTH_ENABLED rules and provider pairs", () => {
  const localWithLiveAuth = runDeployEnv(["--target=local"], {
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GITHUB_ID: "gh-id",
    AUTH_GITHUB_SECRET: "gh-secret",
  });
  assert.equal(localWithLiveAuth.status, 1);
  assert.match(localWithLiveAuth.stderr, /Local-analysis deploy target forbids live auth/);

  const unconfiguredLiveAuth = runDeployEnv(["--target=live"], {
    QWEN_LIVE_ANALYSIS: "true",
    DASHSCOPE_API_KEY: "test-key",
    QWEN_MODEL: "qwen3-vl-plus",
    AUTH_ENABLED: "true",
  });
  assert.equal(unconfiguredLiveAuth.status, 1);
  assert.match(unconfiguredLiveAuth.stderr, /requires AUTH_SECRET/);
  assert.match(
    unconfiguredLiveAuth.stderr,
    /requires at least one configured OAuth provider pair/,
  );

  const partialProvider = runDeployEnv(["--target=live"], {
    QWEN_LIVE_ANALYSIS: "true",
    DASHSCOPE_API_KEY: "test-key",
    QWEN_MODEL: "qwen3-vl-plus",
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GOOGLE_ID: "google-id-only",
  });
  assert.equal(partialProvider.status, 1);
  assert.match(
    partialProvider.stderr,
    /both AUTH_GOOGLE_ID and AUTH_GOOGLE_SECRET/,
  );

  const configuredGoogle = runDeployEnv(["--target=live"], {
    QWEN_LIVE_ANALYSIS: "true",
    DASHSCOPE_API_KEY: "test-key",
    QWEN_MODEL: "qwen3-vl-plus",
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GOOGLE_ID: "google-id",
    AUTH_GOOGLE_SECRET: "google-secret",
  });
  assert.equal(configuredGoogle.status, 0, configuredGoogle.stderr);
  assert.match(configuredGoogle.stdout, /- Auth mode: live/);
  assert.match(configuredGoogle.stdout, /- Live auth configured: yes/);

  const configuredGithub = runDeployEnv(["--target=live"], {
    QWEN_LIVE_ANALYSIS: "true",
    DASHSCOPE_API_KEY: "test-key",
    QWEN_MODEL: "qwen3-vl-plus",
    AUTH_ENABLED: "true",
    AUTH_SECRET: "a".repeat(32),
    AUTH_GITHUB_ID: "github-id",
    AUTH_GITHUB_SECRET: "github-secret",
  });
  assert.equal(configuredGithub.status, 0, configuredGithub.stderr);
  assert.match(configuredGithub.stdout, /- Live auth configured: yes/);
});

test("deploy env validator rejects auth secrets leaked into NEXT_PUBLIC_*", () => {
  const leakedSecret = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_AUTH_SECRET: "leaked-secret",
  });
  assert.equal(leakedSecret.status, 1);
  assert.match(leakedSecret.stderr, /NEXT_PUBLIC_AUTH_SECRET must never be set/);

  const leakedProviderSecret = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_AUTH_GOOGLE_SECRET: "leaked-google-secret",
  });
  assert.equal(leakedProviderSecret.status, 1);
  assert.match(
    leakedProviderSecret.stderr,
    /NEXT_PUBLIC_AUTH_GOOGLE_SECRET must never be set/,
  );

  const leakedGithubSecret = runDeployEnv(["--target=local"], {
    NEXT_PUBLIC_AUTH_GITHUB_SECRET: "leaked-github-secret",
  });
  assert.equal(leakedGithubSecret.status, 1);
  assert.match(
    leakedGithubSecret.stderr,
    /NEXT_PUBLIC_AUTH_GITHUB_SECRET must never be set/,
  );
});

test("deploy env docs avoid legacy demo command while package keeps compatibility alias", () => {
  const packageJson = JSON.parse(readFileSync(join(process.cwd(), "package.json"), "utf8"));
  assert.equal(
    packageJson.scripts["deploy:env:local"],
    "node scripts/validate-deploy-env.mjs --target=local",
  );
  assert.equal(
    packageJson.scripts["deploy:env:local-analysis"],
    "node scripts/validate-deploy-env.mjs --target=local-analysis",
  );
  assert.equal(
    packageJson.scripts["deploy:env:demo"],
    "node scripts/validate-deploy-env.mjs --target=demo",
  );

  const docs = [
    ".github/workflows/ci.yml",
    "README.md",
    "docs/README.md",
    "docs/ops/DEPLOYMENT_CHECKLIST.md",
    "docs/ops/LIVE_QWEN_ROLLOUT.md",
    "docs/ops/POST_LAUNCH.md",
    "docs/ops/PRODUCTION_DEPLOY_LANE.md",
    "docs/ops/PRODUCTION_ENV_READINESS.md",
    "docs/ops/ROLLBACK_CHECKLIST.md",
  ];

  const violations = [];
  for (const file of docs) {
    const source = readFileSync(join(process.cwd(), file), "utf8");
    if (source.includes("deploy:env:demo") || source.includes("--target=demo")) {
      violations.push(file);
    }
  }

  const readme = readFileSync(join(process.cwd(), "README.md"), "utf8");
  const docsReadme = readFileSync(join(process.cwd(), "docs", "README.md"), "utf8");
  assert.match(readme, /npm run deploy:env:local-analysis/);
  assert.match(docsReadme, /npm run deploy:env:local-analysis/);
  assert.match(docsReadme, /deploy:env:local` remains available as a short alias/);

  assert.deepEqual(violations, []);
});
