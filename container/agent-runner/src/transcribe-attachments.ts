import fs from 'fs';
import path from 'path';

import type { MessageInRow } from './db/messages-in.js';

/**
 * Deterministic voice-note transcription, applied in the runner BEFORE the
 * model sees the message.
 *
 * Model-driven transcription (a skill the agent chooses to invoke) proved
 * unreliable: Codex would invoke the ElevenLabs skill once, then on later voice
 * notes improvise — confabulating a nonexistent "local Whisper model" and
 * returning hallucinated transcripts, confidently. The fix is to take the model
 * out of the loop: when an inbound message carries an audio/voice attachment,
 * transcribe it here and inject the transcript into the message content. The
 * model then only ever reads text — it cannot skip transcription or fabricate.
 *
 * Feature gate: the ElevenLabs wrapper installed by `/add-elevenlabs-voice`
 * (`/app/skills/voice-transcribe/transcribe.mjs`). If it's absent, this is a
 * no-op and messages pass through exactly as before — so installs without the
 * skill are unaffected. The wrapper handles auth (OneCLI injects the key) and
 * prints only the transcript to stdout.
 */

const DEFAULT_WRAPPER = '/app/skills/voice-transcribe/transcribe.mjs';
const DEFAULT_WORKSPACE = '/workspace';
const AUDIO_TYPES = new Set(['audio', 'voice']);

interface Attachment {
  type?: string;
  mimeType?: string;
  name?: string;
  localPath?: string;
  transcript?: string;
}

export interface TranscribeOptions {
  wrapper?: string;
  workspace?: string;
  /** Injectable for tests; defaults to spawning the wrapper via Bun. */
  runWrapper?: (wrapper: string, absFile: string) => Promise<string | null>;
}

function isAudioAttachment(a: Attachment): boolean {
  const type = String(a.type ?? '').toLowerCase();
  const mime = String(a.mimeType ?? '').toLowerCase();
  return AUDIO_TYPES.has(type) || mime.startsWith('audio/');
}

/** Spawn the wrapper. Returns the transcript, or null on any failure. */
async function spawnWrapper(wrapper: string, absFile: string): Promise<string | null> {
  // Cache beside the audio so a container restart (which re-fetches the same
  // pending message) doesn't pay for a second Scribe call.
  const cache = `${absFile}.transcript.txt`;
  try {
    if (fs.existsSync(cache)) return fs.readFileSync(cache, 'utf8');
  } catch {
    /* fall through to a live call */
  }

  try {
    const proc = Bun.spawn(['bun', wrapper, absFile], { stdout: 'pipe', stderr: 'pipe' });
    const [out, err, code] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
      proc.exited,
    ]);
    if (code !== 0) {
      console.error(`[transcribe] wrapper exited ${code} for ${absFile}: ${err.trim().slice(0, 300)}`);
      return null;
    }
    const text = out.trim();
    try {
      fs.writeFileSync(cache, text);
    } catch {
      /* cache is best-effort */
    }
    return text;
  } catch (e) {
    console.error(`[transcribe] failed to run wrapper for ${absFile}: ${e}`);
    return null;
  }
}

/**
 * Transcribe every audio/voice attachment in `messages`, mutating each row's
 * `content` JSON in place to add `attachment.transcript`. Non-audio
 * attachments, already-transcribed ones, and messages without a `localPath`
 * are left untouched. Best-effort: a failed transcription leaves the message
 * as-is (the agent still sees the `[audio: …]` marker and the file path).
 */
export async function transcribeAudioAttachments(
  messages: MessageInRow[],
  opts: TranscribeOptions = {},
): Promise<void> {
  const wrapper = opts.wrapper ?? DEFAULT_WRAPPER;
  const workspace = opts.workspace ?? DEFAULT_WORKSPACE;
  const runWrapper = opts.runWrapper ?? spawnWrapper;

  // Gate: no wrapper installed → feature off, pass through unchanged.
  try {
    if (!fs.existsSync(wrapper)) return;
  } catch {
    return;
  }

  for (const msg of messages) {
    if (msg.kind !== 'chat' && msg.kind !== 'chat-sdk') continue;

    let content: { attachments?: Attachment[] } | undefined;
    try {
      content = JSON.parse(msg.content);
    } catch {
      continue;
    }
    const attachments = content?.attachments;
    if (!Array.isArray(attachments) || attachments.length === 0) continue;

    let mutated = false;
    for (const a of attachments) {
      if (!a || typeof a !== 'object') continue;
      if (a.transcript) continue;
      if (!isAudioAttachment(a) || !a.localPath) continue;

      const absFile = path.join(workspace, a.localPath);
      const transcript = await runWrapper(wrapper, absFile);
      if (transcript != null && transcript.length > 0) {
        a.transcript = transcript;
        mutated = true;
        console.error(`[transcribe] transcribed ${a.name ?? a.localPath} (${transcript.length} chars)`);
      }
    }

    if (mutated) msg.content = JSON.stringify(content);
  }
}
