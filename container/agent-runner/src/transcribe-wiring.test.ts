import { describe, expect, test } from 'bun:test';
import fs from 'fs';

import type { MessageInRow } from './db/messages-in.js';
import { formatMessages } from './formatter.js';

function pollLoopSource(): string {
  return fs.readFileSync(new URL('./poll-loop.ts', import.meta.url), 'utf8');
}

describe('voice transcription runner wiring', () => {
  test('transcribes both initial and follow-up batches before formatting', () => {
    const source = pollLoopSource();
    const importMatches = source.match(
      /import \{ transcribeAudioAttachments \} from '\.\/transcribe-attachments\.js';/g,
    );
    const callMatches = [...source.matchAll(/await transcribeAudioAttachments\(keep\);/g)];

    expect(importMatches).toHaveLength(1);
    expect(callMatches).toHaveLength(2);

    const initialFormat = source.indexOf('const prompt = formatMessagesWithCommands(keep');
    const followUpFormat = source.indexOf('const prompt = formatMessages(keep)');
    expect(initialFormat).toBeGreaterThan(callMatches[0].index);
    expect(followUpFormat).toBeGreaterThan(callMatches[1].index);
    expect(callMatches[1].index).toBeGreaterThan(initialFormat);
  });

  test('renders a runner-produced transcript as message content', () => {
    const message = {
      id: 'voice-1',
      seq: 1,
      kind: 'chat',
      timestamp: '2026-08-08T10:00:00.000Z',
      status: 'pending',
      process_after: null,
      recurrence: null,
      tries: 0,
      trigger: 1,
      platform_id: null,
      channel_type: null,
      thread_id: null,
      content: JSON.stringify({
        sender: 'Voice User',
        text: '',
        attachments: [
          {
            type: 'audio',
            name: 'voice.ogg',
            localPath: 'inbox/voice-1/voice.ogg',
            transcript: 'spoken words',
          },
        ],
      }),
    } satisfies MessageInRow;

    expect(formatMessages([message])).toContain('Transcript: "spoken words"');
  });
});
