# AGENTS.md — working in this repository

Instructions for any AI coding agent (Codex, Claude Code, Cursor, Copilot,
Gemini CLI, …). Read this before making changes.

## What this repo is

`qwen-ui-lab` — a Next.js app that turns UI screenshots into inspectable
React + Tailwind **export packages**. Upload a screenshot → inspect detected
structure → correct detection boxes → preview a component draft → download a
multi-file export package, or send it to a Gist / repo compare URL.

**Local (heuristic) analysis is the default and needs no paid vision
provider.** Live Qwen vision is opt-in and requires *both*
`DASHSCOPE_API_KEY` and `QWEN_LIVE_ANALYSIS=true`. An API key alone does not
enable upstream calls. Never expose provider secrets through `NEXT_PUBLIC_*`.

**Project status:** Finished product as-is (maintenance and security fixes only; no new features or external OAuth planned).

> The Next.js version here has breaking changes versus most training data.
> Read the relevant guide in `node_modules/next/dist/docs/` before writing
> framework code. See also `docs/AGENTS.md`.

## Identity — read this first

`gh` on the maintainer's machine silently flips to a secondary work account.
**Confirm before any push, merge, or API write:**

```sh
gh auth status
gh auth switch --user Iron-Mark   # if it is not already Iron-Mark
```

A CI check named **`identity-guard`** fails any PR whose commits carry a
forbidden identity in the author, committer, or a
`Co-authored-by:`/`Signed-off-by:` trailer. Its pattern lives in the
`IDENTITY_GUARD_PATTERN` secret — **never put identity values in repo content,
workflow files, docs, or PR bodies.**

**Never add AI attribution or co-authorship trailers to commits or PRs.**

## Branch flow

`feature → dev → main`, **squash merges**. Checks on PRs: `PR Checks`
(lint / test / validate:docs / build) and `PR E2E Smoke`
(`npm run test:e2e:pr-smoke`, chromium). Full CI (`ci.yml`) — security audit,
quality, web audits, visual regression, LCP budget — runs on push to `main`,
**not** on PRs.

Because merges are squashed, **`dev` accumulates commits `main` will never
have.** Ahead/behind counts and `gh api .../compare/main...dev` file lists are
misleading. Compare trees instead:

```sh
gh api repos/Iron-Mark/qwen-ui-lab/commits/main --jq '.commit.tree.sha'
gh api repos/Iron-Mark/qwen-ui-lab/commits/dev  --jq '.commit.tree.sha'
```

Equal hashes mean the branches agree.

## Verify before you claim

```sh
npm run check          # lint + unit tests (node --test)
npm run validate:docs  # local Markdown links
npm run build          # production build
```

`npm run check:full` adds screenshot-archive validation and the build.
Browser-facing changes: `npm run test:e2e`, `test:e2e:visual`, `test:e2e:pwa`.

## Product copy is enforced by tests

`src/lib/product-labels.mjs` holds banned internal labels, and
`tests/public-copy-guardrail.test.mjs` fails the build if public copy uses
them. Notably:

- The canonical term is **"export package"** in *sentence case*. Title-Case
  "Export Package" is itself a banned string.
- Legacy terms are rejected: "starter package", "generated scaffold", "bundle"
  / "handoff bundle", "project handoff", "demo"/"mock"/"stub" phrasing.
- The same test **parses backticked paths in `docs/specs/ARTIFACT_CHECKLIST.md`
  and asserts each file exists**, and requires every `docs/specs/*.md` to be
  listed in `PUBLIC_COPY_FILES`. Moving or deleting those files breaks
  `npm test` unless you update the test together.

Run `npm test` after touching any user-visible string or any file under
`docs/specs/`.

## Dependency & Security Status

As of 2026-11-20 on `dev`, `brace-expansion@1` (`^1.1.21`) and `brace-expansion@5`
(`^5.0.12`) are pinned in `package.json` overrides, `Next.js` is at `16.4.5`,
and `npm audit` reports `0` vulnerabilities. Do not force-override
`brace-expansion` globally to a single major, as eslint depends on `minimatch@3`.

## Housekeeping

- Do not delete-and-reinstall `node_modules` as "cleanup".
- Refresh committed screenshots from a **production** preview
  (`npm run build && npm run start -- -p 3001`, then
  `npm run capture:screenshots -- --base-url http://localhost:3001`) so no dev
  chrome, toasts, or local paths leak into the archive.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
