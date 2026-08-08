---
name: voice-transcribe
description: How voice notes and audio attachments are transcribed (ElevenLabs Scribe). Transcription is automatic — this explains what you'll see and how to re-transcribe on request.
---

# Voice Transcription (ElevenLabs Scribe)

**Voice notes are transcribed automatically, before you see them.** When a user
sends a voice note or audio file, the runner transcribes it via ElevenLabs and
injects the text into the incoming message:

```
[audio: attachment-1783258644648.ogg — saved to /workspace/inbox/<msg-id>/attachment-1783258644648.ogg]
Transcript: "Can you reschedule my 3pm to tomorrow morning?"
```

## What to do

**Just read the `Transcript: "…"` line and respond to it** as if the user had
typed it. The message text itself is usually empty — the transcript IS the
message. Nothing to run.

**Hard rules:**
- **Never** claim to transcribe with a "local Whisper model", "Transformers", or
  any tool other than what's described here. The only transcriber is ElevenLabs
  Scribe, run automatically by the runner. If there is no `Transcript:` line,
  transcription hasn't happened — say so; do NOT invent a transcript.
- Do not echo the transcript back unless the user asks "what did I say?". Act on
  the request and reply with the result.

## Re-transcribing on request (manual)

The only time you run anything yourself is when the user explicitly asks to
re-transcribe — e.g. "try again forcing Lithuanian" or "use the other model".
Then run the wrapper on the saved file path and use its stdout:

```bash
bun /app/skills/voice-transcribe/transcribe.mjs /workspace/inbox/<msg-id>/<file>.ogg
```

- It prints only the transcript to stdout.
- Default model is `scribe_v2`; pass `scribe_v1` as a second arg to use the older one.
- Scribe auto-detects language — you do not need to (and cannot) "set a language";
  if a result looks wrong, the audio is likely noisy, not the language setting.
- Works with any audio/video container ElevenLabs accepts (ogg, mp3, m4a, wav, mp4, …).

## Auth

Handled automatically by OneCLI — the wrapper sends a placeholder `xi-api-key`
header and the gateway injects the real ElevenLabs key for `api.elevenlabs.io`.
You never see or handle the raw key, and you never need to ask the user for it.

## Errors

| Symptom | Meaning / fix |
|---------|---------------|
| `401` / "no ElevenLabs credential" | The ElevenLabs key isn't in OneCLI or isn't assigned to this agent. Tell the operator to run `/add-elevenlabs-voice` on the host (or assign the existing secret). |
| `file not found` | The `localPath` was wrong — use the exact path from the attachment line, prefixed with `/workspace/`. |
| `request failed` | Network/proxy issue reaching `api.elevenlabs.io`. Report to the user; don't loop. |
| Empty output | Silence or unsupported audio. Ask the user to resend. |
