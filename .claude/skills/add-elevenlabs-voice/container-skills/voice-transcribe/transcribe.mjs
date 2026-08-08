#!/usr/bin/env bun
// eleven-transcribe — transcribe a voice/audio file via ElevenLabs Scribe.
//
// Usage: bun /app/skills/voice-transcribe/transcribe.mjs <audio-file> [model_id]
//
// Auth is handled by OneCLI: we send a placeholder `xi-api-key` header and the
// gateway (HTTPS_PROXY) overwrites it with the real key for api.elevenlabs.io —
// the same pattern the Vercel CLI uses with `--token placeholder`. No raw key
// ever lives in the container. Bun's fetch natively honors HTTPS_PROXY and
// NODE_EXTRA_CA_CERTS, so it traverses the OneCLI proxy the same way the
// agent-runner reaches the Anthropic API.
//
// Prints the transcript to stdout (nothing else), so callers can capture it
// directly as the message text. Errors go to stderr with a non-zero exit.

const ENDPOINT = 'https://api.elevenlabs.io/v1/speech-to-text';
const DEFAULT_MODEL = 'scribe_v2';

const [, , file, model = DEFAULT_MODEL] = process.argv;

if (!file) {
  console.error('usage: transcribe.mjs <audio-file> [model_id]');
  process.exit(2);
}

const audio = Bun.file(file);
if (!(await audio.exists())) {
  console.error(`eleven-transcribe: file not found: ${file}`);
  process.exit(2);
}

const form = new FormData();
form.append('model_id', model);
// Explicit filename so the multipart part keeps the original extension, which
// helps Scribe sniff the container format (e.g. .ogg from a Telegram voice note).
form.append('file', new Blob([await audio.arrayBuffer()]), file.split('/').pop());

let res;
try {
  res = await fetch(ENDPOINT, {
    method: 'POST',
    // OneCLI overwrites this header value with the real key at the proxy.
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY || 'placeholder' },
    body: form,
    signal: AbortSignal.timeout(120_000),
  });
} catch (err) {
  console.error(`eleven-transcribe: request failed — ${err?.message || err}`);
  process.exit(1);
}

if (!res.ok) {
  const detail = await res.text().catch(() => '');
  console.error(`eleven-transcribe: ${res.status} ${res.statusText} ${detail}`.trim());
  // 401 almost always means the ElevenLabs credential isn't in OneCLI (or isn't
  // assigned to this agent). Surface that hint rather than a bare status.
  if (res.status === 401) {
    console.error('eleven-transcribe: no ElevenLabs credential — ask the operator to add one via OneCLI.');
  }
  process.exit(1);
}

let json;
try {
  json = await res.json();
} catch {
  console.error('eleven-transcribe: unparseable response from ElevenLabs');
  process.exit(1);
}

process.stdout.write((json.text ?? '').toString());
