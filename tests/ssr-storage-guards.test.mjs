import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const STORAGE_FILES = [
  "src/features/pwa/components/PwaInstallBanner.tsx",
  "src/components/providers/ThemeProvider.tsx",
  "src/features/analysis/components/UploadFlow.tsx",
  "src/features/account/lib/auth.client.mjs",
  "src/features/share/lib/share-result.client.ts",
  "src/features/analysis/lib/session-history.client.ts",
];

describe("SSR browser storage guards", () => {
  it("never accesses bare localStorage or sessionStorage without window", () => {
    for (const relPath of STORAGE_FILES) {
      const source = readFileSync(new URL(`../${relPath}`, import.meta.url), "utf8");
      const bareAccess = source.match(/(?<!window\.)\b(?:localStorage|sessionStorage)\./g);
      assert.equal(
        bareAccess,
        null,
        `${relPath} has unguarded bare storage access: ${bareAccess?.join(", ")}`,
      );
      assert.match(
        source,
        /typeof window === "undefined"/,
        `${relPath} must guard browser storage behind typeof window === "undefined"`,
      );
    }
  });

  it("defers PwaInstallBanner dismissed lookup until client effect", () => {
    const source = readFileSync(
      new URL("../src/features/pwa/components/PwaInstallBanner.tsx", import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(source, /useRef\(readDismissed\(\)\)/);
    assert.match(source, /dismissedRef\.current = readDismissed\(\)/);
  });
});
