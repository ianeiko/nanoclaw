# Remove ElevenLabs Voice Transcription

Every step is idempotent — safe to re-run.

## 1. Remove the container skill

```bash
rm -rf container/skills/voice-transcribe
# Drop any dangling per-group symlinks (regenerated fresh on next spawn anyway).
for session_dir in data/v2-sessions/ag-*; do
  rm -f "$session_dir"/.claude*/skills/voice-transcribe 2>/dev/null
done
```

## 2. Remove the validation test (if copied)

```bash
rm -f src/voice-transcribe.test.ts
```

## 3. Remove the deterministic runner hook

Remove the skill-owned runner files:

```bash
rm -f container/agent-runner/src/transcribe-attachments.ts
rm -f container/agent-runner/src/transcribe-attachments.test.ts
rm -f container/agent-runner/src/transcribe-wiring.test.ts
```

From `container/agent-runner/src/poll-loop.ts`, delete:

- the `transcribeAudioAttachments` import;
- both `await transcribeAudioAttachments(keep);` calls.

From `container/agent-runner/src/formatter.ts`, delete the transcript block that
starts with `const transcript = a.transcript`, then restore the local-path return
to:

```typescript
      return `[${type}: ${escapeXml(name)} — saved to ${escapeXml(localPath)}]`;
```

Validate the removal:

```bash
pnpm exec tsc -p container/agent-runner/tsconfig.json --noEmit
(cd container/agent-runner && bun test)
```

## 4. Remove the OneCLI credential

Delete the ElevenLabs secret and strip its id from every agent's assigned list.
`set-secrets` replaces the whole list, so read, filter, and write back per agent:

```bash
ELEVEN_SECRET_ID=$(onecli secrets list | jq -r '.data[] | select(.name | test("(?i)eleven")) | .id' | head -1)
if [ -n "$ELEVEN_SECRET_ID" ]; then
  for agent in $(onecli agents list | jq -r '.data[].id'); do
    REMAINING=$(onecli agents secrets --id "$agent" | jq -r --arg id "$ELEVEN_SECRET_ID" '[.data[] | select(. != $id)] | join(",")')
    onecli agents set-secrets --id "$agent" --secret-ids "$REMAINING"
  done
  onecli secrets delete --id "$ELEVEN_SECRET_ID"
fi
```

Keep the secret if other tooling also uses your ElevenLabs key.

## 5. Restart running containers

```bash
docker ps --format "{{.ID}} {{.Names}}" | grep nanoclaw-v2 | awk '{print $1}' | xargs -r docker stop
```
