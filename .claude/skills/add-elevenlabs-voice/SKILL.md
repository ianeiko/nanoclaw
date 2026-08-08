---
name: add-elevenlabs-voice
description: Give NanoClaw agents voice-note transcription via ElevenLabs Scribe. Installs a container skill that transcribes audio/voice attachments to text, using OneCLI-managed credentials. Use when the user wants agents to understand voice messages on Telegram, WhatsApp, or any channel that delivers audio attachments.
---

# Add ElevenLabs Voice Transcription

This skill lets agents transcribe voice notes and audio attachments to text using
ElevenLabs Scribe. Incoming audio already lands in the session inbox as a file
(`/workspace/inbox/<msg-id>/<file>`) — this skill adds a wrapper that turns that
file into text, plus the OneCLI credential wiring.

**No image rebuild is required.** The wrapper runs on Bun (already in the agent
image) and calls the ElevenLabs REST API directly through the OneCLI proxy — no
new npm package, no Dockerfile change.

**Principle:** Do the work — don't tell the user to do it. Only ask for input
when it genuinely requires manual action (pasting the API key).

## Phase 1: Pre-flight

### Check the installation state

```bash
test -d container/skills/voice-transcribe && echo "CONTAINER_SKILL_PRESENT" || echo "CONTAINER_SKILL_MISSING"
test -f container/agent-runner/src/transcribe-attachments.ts && echo "RUNNER_HELPER_PRESENT" || echo "RUNNER_HELPER_MISSING"
grep -q 'transcribeAudioAttachments' container/agent-runner/src/poll-loop.ts && echo "RUNNER_WIRING_PRESENT" || echo "RUNNER_WIRING_MISSING"
```

Continue through the install phases. Every step is idempotent and fills any
missing part of a partial installation.

### Check prerequisites

OneCLI is required for credential injection:

```bash
onecli version 2>/dev/null && echo "ONECLI_OK" || echo "ONECLI_MISSING"
```

If `ONECLI_MISSING`, tell the user to run `/init-onecli` first, then retry. Stop here.

## Phase 2: Install the Container Skill

Copy the bundled container skill (SKILL.md + the `transcribe.mjs` wrapper) into
the shared container skills directory:

```bash
rsync -a .claude/skills/add-elevenlabs-voice/container-skills/ container/skills/
```

Verify:

```bash
head -3 container/skills/voice-transcribe/SKILL.md && test -f container/skills/voice-transcribe/transcribe.mjs && echo "OK"
```

Groups whose skill selection is `all` (the default) pick this up automatically on
their next spawn. For any group pinned to an explicit skill list, add
`voice-transcribe`:

```bash
# Inspect a group's selection; only needed if it's NOT "all".
ncl groups config get --id <group-id> | grep -i skills
```

## Phase 2b: Install the deterministic runner hook

The runner transcribes audio before formatting the prompt. This makes the
transcript message content instead of relying on the model to invoke the
container skill.

Copy the helper, its behavior test, and the wiring test:

```bash
cp .claude/skills/add-elevenlabs-voice/runner/transcribe-attachments.ts container/agent-runner/src/transcribe-attachments.ts
cp .claude/skills/add-elevenlabs-voice/runner/transcribe-attachments.test.ts container/agent-runner/src/transcribe-attachments.test.ts
cp .claude/skills/add-elevenlabs-voice/runner/transcribe-wiring.test.ts container/agent-runner/src/transcribe-wiring.test.ts
```

Wire `container/agent-runner/src/poll-loop.ts` idempotently:

1. If the import is absent, add this import beside the other local imports:

   ```typescript
   import { transcribeAudioAttachments } from './transcribe-attachments.js';
   ```

2. Count exact calls with:

   ```bash
   grep -c 'await transcribeAudioAttachments(keep);' container/agent-runner/src/poll-loop.ts
   ```

   If the count is zero, insert the call immediately before
   `formatMessagesWithCommands(keep, ...)` in the main loop and immediately
   before `formatMessages(keep)` in the active-query follow-up handler. If the
   count is two, leave the file unchanged. For any other count, stop and inspect
   the partial wiring instead of adding more calls.

Wire `container/agent-runner/src/formatter.ts` idempotently. If the file already
contains `a.transcript`, leave it unchanged. Otherwise, insert this exact block
after `const url = a.url || '';` in `formatAttachments`:

```typescript
    // A transcript is authoritative (produced by the runner via ElevenLabs
    // before the model saw the message). Surface it inline so the agent treats
    // it as the message content — voice notes usually carry empty text.
    const transcript = a.transcript
      ? `\nTranscript: "${escapeXml(String(a.transcript))}"`
      : '';
```

Then append `${transcript}` to the local-path attachment return:

```typescript
      return `[${type}: ${escapeXml(name)} — saved to ${escapeXml(localPath)}]${transcript}`;
```

`runner/reach-ins.diff` is an informational review aid against the captured
NanoClaw base. Use the semantic anchors above rather than applying that diff
blindly after an upstream update.

Validate the runner integration:

```bash
pnpm exec tsc -p container/agent-runner/tsconfig.json --noEmit
(cd container/agent-runner && bun test)
```

## Phase 3: Configure Credentials

### Check whether an ElevenLabs credential already exists

```bash
onecli secrets list 2>/dev/null | grep -i eleven
```

If one exists, skip to Phase 4.

### Add the ElevenLabs API key

Ask the user for their key:

> I need your ElevenLabs API key. Get it from https://elevenlabs.io/app/settings/api-keys
> (create one with Speech-to-Text access). Paste it here — I'll store it in the
> OneCLI vault; it never touches the container in raw form.

Once provided, register it as a generic secret keyed to the ElevenLabs host and
the `xi-api-key` header:

```bash
onecli secrets create \
  --name "ElevenLabs API Key" \
  --type generic \
  --value "<KEY>" \
  --host-pattern "api.elevenlabs.io" \
  --header-name "xi-api-key"
```

Verify:

```bash
onecli secrets list | grep -i eleven
```

### Assign the secret to agents

Agents in `all` secret mode get every matching secret automatically — no action
needed. For agents in `selective` mode, assign it explicitly. This loop is
idempotent and safe for both modes (it merges, never clobbers):

```bash
ELEVEN_SECRET_ID=$(onecli secrets list | jq -r '.data[] | select(.name | test("(?i)eleven")) | .id' | head -1)
for agent in $(onecli agents list | jq -r '.data[].id'); do
  CURRENT=$(onecli agents secrets --id "$agent" | jq -r '[.data[]] | join(",")')
  MERGED=$(printf '%s' "$CURRENT,$ELEVEN_SECRET_ID" | tr ',' '\n' | grep -v '^$' | sort -u | paste -sd ',' -)
  onecli agents set-secrets --id "$agent" --secret-ids "$MERGED"
done
```

## Phase 4: Restart Running Containers

Container skills are wired via symlinks regenerated on each spawn, so no manual
sync is needed — just stop the running containers so they respawn with the new
skill and credential on next wake:

```bash
docker ps --format "{{.ID}} {{.Names}}" | grep nanoclaw-v2 | awk '{print $1}' | xargs -r docker stop
```

(If this install uses Apple containers instead of Docker, stop them with the
equivalent `container` CLI.)

## Phase 5 (optional): Validate the wrapper

Confirm the wrapper's shape hasn't drifted from the ElevenLabs API (endpoint,
model, argv handling). This runs on the host with vitest:

```bash
cp .claude/skills/add-elevenlabs-voice/voice-transcribe.test.ts src/voice-transcribe.test.ts
pnpm exec vitest run src/voice-transcribe.test.ts
```

## Done

Send a voice note to any wired channel (e.g. the Upis Telegram bot). The runner
calls the wrapper before the model sees the message, adds `Transcript: "…"` to
the formatted attachment, and lets the agent respond to the spoken content. The
full command reference remains available through the `voice-transcribe`
container skill.

To remove, see `REMOVE.md`.
