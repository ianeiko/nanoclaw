---
name: dvyni-patches
description: Apply the Dvyni fork-specific patches after the Telegram and Codex registry skills. Use when rebuilding or updating the Dvyni NanoClaw fork, especially to restore multi-bot Telegram support, Codex runtime-skill linking and timeout behavior, and Codex file events.
---

# Apply Dvyni patches

Run commands from the NanoClaw repository root. Apply this skill only after
`/add-telegram` and `/add-codex`.

## 1. Check prerequisites

```bash
test -f src/channels/telegram.ts
test -f container/agent-runner/src/providers/codex.ts
```

If either file is absent, run the corresponding registry skill and repeat the
check. Do not apply the bundled diffs directly.

## 2. Copy the patched files

The `files/` tree mirrors repository-relative paths. Copy it over the checkout:

```bash
rsync -a .claude/skills/dvyni-patches/files/ ./
```

This restores:

- multi-bot Telegram adapter construction and channel-name resolution;
- Codex runtime-skill symlinks and the 30-minute turn timeout;
- the Codex app-server and test adjustments that support those behaviors.

## 3. Register Codex file events

Check whether `container/agent-runner/src/providers/types.ts` already contains:

```typescript
  | { type: 'file'; path: string }
```

If it is absent, insert that exact union member immediately after the
`{ type: 'result'; ... }` member of `ProviderEvent`. If it is present, leave the
file unchanged. This fills the `/add-codex` install gap: the provider emits file
events, so the shared provider event type must accept them.

## 4. Validate

```bash
pnpm exec tsc -p container/agent-runner/tsconfig.json --noEmit
(cd container/agent-runner && bun test)
pnpm test
```

## Registry bases and upgrades

The bundled copies were derived from these registry commits:

- Telegram: `origin/channels@90dd87df7349a6fe37fdc59e8e248c423df78822`
- Codex: `origin/providers@842f6ba5658c9ca9a68037f0226c20e8e24c5835`

The files under `diffs/` are review aids against those bases. After fetching a
new Telegram or Codex registry payload, re-derive the intended changes against
the new base and refresh both `files/` and `diffs/`. Never copy stale patched
files blindly onto a new registry version.

When `/update-nanoclaw` offers to reapply `/add-telegram` or `/add-codex`, either
decline or run this skill immediately afterward; the registry payload replaces
the patched files.

To remove these patches while keeping Telegram and Codex installed, follow
`REMOVE.md`.
