import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { transcribeAudioAttachments } from './transcribe-attachments.js';
import type { MessageInRow } from './db/messages-in.js';

// The runner transcribes voice/audio attachments before the model sees them.
// These tests pin: it injects the transcript into content, only touches audio,
// no-ops without the wrapper, and is best-effort on failure.

let tmp: string;
let wrapper: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'transcribe-'));
  wrapper = path.join(tmp, 'transcribe.mjs');
  fs.writeFileSync(wrapper, '// present\n'); // existence is the feature gate
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function msg(content: unknown, kind = 'chat-sdk'): MessageInRow {
  return { id: 'm1', kind, content: JSON.stringify(content) } as MessageInRow;
}

const okRunner = (_w: string, _f: string) => Promise.resolve('the transcript');

test('injects transcript into an audio attachment', async () => {
  const m = msg({ text: '', attachments: [{ type: 'audio', mimeType: 'audio/ogg', localPath: 'inbox/m/a.ogg' }] });
  await transcribeAudioAttachments([m], { wrapper, runWrapper: okRunner });
  const out = JSON.parse(m.content);
  expect(out.attachments[0].transcript).toBe('the transcript');
});

test('detects audio by mimeType even when type is generic (file)', async () => {
  const m = msg({ attachments: [{ type: 'file', mimeType: 'audio/mpeg', localPath: 'inbox/m/a.mp3' }] });
  await transcribeAudioAttachments([m], { wrapper, runWrapper: okRunner });
  expect(JSON.parse(m.content).attachments[0].transcript).toBe('the transcript');
});

test('leaves non-audio attachments untouched', async () => {
  const m = msg({ attachments: [{ type: 'image', mimeType: 'image/png', localPath: 'inbox/m/a.png' }] });
  await transcribeAudioAttachments([m], { wrapper, runWrapper: okRunner });
  expect(JSON.parse(m.content).attachments[0].transcript).toBeUndefined();
});

test('skips attachments that already have a transcript', async () => {
  let calls = 0;
  const counting = (_w: string, _f: string) => {
    calls++;
    return Promise.resolve('new');
  };
  const m = msg({ attachments: [{ type: 'audio', localPath: 'inbox/m/a.ogg', transcript: 'existing' }] });
  await transcribeAudioAttachments([m], { wrapper, runWrapper: counting });
  expect(calls).toBe(0);
  expect(JSON.parse(m.content).attachments[0].transcript).toBe('existing');
});

test('no-ops (does not mutate) when the wrapper is absent', async () => {
  const original = { attachments: [{ type: 'audio', localPath: 'inbox/m/a.ogg' }] };
  const m = msg(original);
  await transcribeAudioAttachments([m], { wrapper: path.join(tmp, 'nope.mjs'), runWrapper: okRunner });
  expect(m.content).toBe(JSON.stringify(original));
});

test('best-effort: a failed transcription leaves the message unchanged', async () => {
  const failing = (_w: string, _f: string) => Promise.resolve(null);
  const original = { attachments: [{ type: 'audio', localPath: 'inbox/m/a.ogg' }] };
  const m = msg(original);
  await transcribeAudioAttachments([m], { wrapper, runWrapper: failing });
  expect(m.content).toBe(JSON.stringify(original));
});

test('passes the workspace-joined absolute path to the wrapper', async () => {
  let seen = '';
  const capture = (_w: string, f: string) => {
    seen = f;
    return Promise.resolve('x');
  };
  const m = msg({ attachments: [{ type: 'audio', localPath: 'inbox/m/a.ogg' }] });
  await transcribeAudioAttachments([m], { wrapper, workspace: '/workspace', runWrapper: capture });
  expect(seen).toBe('/workspace/inbox/m/a.ogg');
});

test('ignores non-chat message kinds', async () => {
  const m = msg({ attachments: [{ type: 'audio', localPath: 'inbox/m/a.ogg' }] }, 'system');
  await transcribeAudioAttachments([m], { wrapper, runWrapper: okRunner });
  expect(JSON.parse(m.content).attachments[0].transcript).toBeUndefined();
});
