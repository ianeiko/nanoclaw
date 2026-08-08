---
name: dvyni-recipe
description: Rebuild, verify, and export the Dvyni NanoClaw fork as an ordered recipe of skills. Use when recreating the fork on clean upstream, checking its composed customizations, exporting its patch, or preparing an upstream update.
---

# Rebuild the Dvyni fork

Run commands from the NanoClaw repository root. This recipe is fork-only and is
not intended for an upstream NanoClaw contribution.

## Apply in order

1. Run `/add-telegram`.
2. Run `/add-codex`.
3. Run `/add-elevenlabs-voice`.
4. Run `/dvyni-patches` last.

`/dvyni-patches` requires the Telegram and Codex payloads. Codex requires its
`ProviderEvent` file variant. The deterministic voice runner hook is harmless
without the `voice-transcribe` wrapper and produces transcripts only when the
ElevenLabs credential is available through OneCLI.

## Verify the composed fork

```bash
pnpm run build
pnpm test
pnpm exec tsc -p container/agent-runner/tsconfig.json --noEmit
(cd container/agent-runner && bun test)
./container/build.sh
```

## Export the fork patch

```bash
git diff $(git merge-base HEAD upstream/main) HEAD -- . ':(exclude)groups' > dvyni-fork.patch
```

If the checkout has no `upstream` remote, substitute the remote that points to
`nanocoai/nanoclaw`.

## Upgrade safely

Always update through `/update-nanoclaw`; never use a raw pull or merge. Do not
reapply `/add-telegram` or `/add-codex` without running `/dvyni-patches`
afterward, because those registry payloads replace the patched files.
