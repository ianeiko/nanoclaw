# Remove Dvyni patches

Run commands from the NanoClaw repository root. These steps keep the Telegram
and Codex registry payloads installed and remove only the Dvyni-specific layer.

## 1. Restore the pinned registry files

```bash
git restore --source 90dd87df7349a6fe37fdc59e8e248c423df78822 -- \
  src/channels/telegram.ts

git restore --source 842f6ba5658c9ca9a68037f0226c20e8e24c5835 -- \
  src/providers/codex-agents-md.ts \
  container/agent-runner/src/providers/codex.ts \
  container/agent-runner/src/providers/codex-app-server.ts \
  container/agent-runner/src/providers/codex.turns.test.ts \
  container/agent-runner/src/providers/codex-app-server.test.ts

rm -f container/agent-runner/src/providers/codex-skills.test.ts
```

If either pinned object is unavailable, fetch the corresponding registry branch
from the NanoClaw upstream remote, then repeat the restore.

## 2. Remove the file-event union member

If present, delete this exact line from
`container/agent-runner/src/providers/types.ts`:

```typescript
  | { type: 'file'; path: string }
```

## 3. Validate

```bash
pnpm exec tsc -p container/agent-runner/tsconfig.json --noEmit
(cd container/agent-runner && bun test)
pnpm test
```
