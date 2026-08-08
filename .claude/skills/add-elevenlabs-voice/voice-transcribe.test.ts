/**
 * Drift guard for the ElevenLabs voice-transcribe wrapper (host tree, vitest).
 *
 * add-elevenlabs-voice ships a Bun wrapper (`container/skills/voice-transcribe/
 * transcribe.mjs`) that agents invoke at runtime to transcribe audio. It's not
 * imported or typed by the host, so `tsc` can't catch it drifting away from the
 * ElevenLabs API. This structural test stands in for that: it asserts the
 * wrapper still targets the right endpoint, sends the credential header OneCLI
 * injects on, and reads its audio path from argv. Break any of those and the
 * runtime call silently fails — this goes red first.
 */
import fs from 'fs';
import path from 'path';

import { describe, it, expect } from 'vitest';

function wrapper(): string {
  // Walk up to the repo root (dir holding container/skills), so the test works
  // whether it's copied into src/ or run from the skill folder.
  let dir = __dirname;
  for (let i = 0; i < 8; i++) {
    const candidate = path.join(dir, 'container', 'skills', 'voice-transcribe', 'transcribe.mjs');
    if (fs.existsSync(candidate)) return fs.readFileSync(candidate, 'utf8');
    dir = path.dirname(dir);
  }
  throw new Error('container/skills/voice-transcribe/transcribe.mjs not found walking up from ' + __dirname);
}

describe('voice-transcribe wrapper targets the ElevenLabs Scribe API', () => {
  const text = wrapper();

  it('POSTs to the speech-to-text endpoint', () => {
    expect(text).toContain('https://api.elevenlabs.io/v1/speech-to-text');
  });

  it('sends the xi-api-key header OneCLI injects on', () => {
    expect(text).toMatch(/xi-api-key/);
  });

  it('defaults to a valid Scribe model id', () => {
    expect(text).toMatch(/scribe_v[12]/);
  });

  it('reads the audio file path from argv', () => {
    expect(text).toMatch(/process\.argv/);
  });
});
