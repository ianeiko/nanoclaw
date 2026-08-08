import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

import { linkRuntimeSkillsIntoCodexHome } from './codex.js';

// Codex only auto-discovers skills under `$CODEX_HOME/skills/<name>`. These
// tests pin the bridge that links NanoClaw runtime skills (mounted elsewhere)
// into that dir, and its safety rules: never clobber real dirs, skip dotfiles,
// stay idempotent.

let tmp: string;
let sharedSkills: string; // stand-in for /app/skills (real skill source)
let runtimeDir: string; //   stand-in for /workspace/agent/.agents/skills
let codexHome: string; //    stand-in for $CODEX_HOME

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-skills-'));
  sharedSkills = path.join(tmp, 'app-skills');
  runtimeDir = path.join(tmp, 'runtime-skills');
  codexHome = path.join(tmp, 'codex-home');
  fs.mkdirSync(sharedSkills, { recursive: true });
  fs.mkdirSync(runtimeDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Create a real skill dir under sharedSkills and a runtime symlink to it. */
function addRuntimeSkill(name: string): string {
  const real = path.join(sharedSkills, name);
  fs.mkdirSync(real, { recursive: true });
  fs.writeFileSync(path.join(real, 'SKILL.md'), `---\nname: ${name}\n---\n`);
  fs.symlinkSync(real, path.join(runtimeDir, name));
  return real;
}

test('links each runtime skill into $CODEX_HOME/skills, resolved to the real source', () => {
  const realA = addRuntimeSkill('voice-transcribe');
  addRuntimeSkill('vercel-cli');

  linkRuntimeSkillsIntoCodexHome(runtimeDir, codexHome);

  const link = path.join(codexHome, 'skills', 'voice-transcribe');
  expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
  expect(fs.readlinkSync(link)).toBe(fs.realpathSync(realA));
  expect(fs.existsSync(path.join(link, 'SKILL.md'))).toBe(true);
  expect(fs.existsSync(path.join(codexHome, 'skills', 'vercel-cli'))).toBe(true);
});

test('skips dotfile entries like .system', () => {
  fs.mkdirSync(path.join(runtimeDir, '.system'), { recursive: true });
  addRuntimeSkill('welcome');

  linkRuntimeSkillsIntoCodexHome(runtimeDir, codexHome);

  expect(fs.existsSync(path.join(codexHome, 'skills', '.system'))).toBe(false);
  expect(fs.existsSync(path.join(codexHome, 'skills', 'welcome'))).toBe(true);
});

test('never clobbers a real (agent-authored) skill dir of the same name', () => {
  addRuntimeSkill('notes');
  const skillsDest = path.join(codexHome, 'skills');
  fs.mkdirSync(path.join(skillsDest, 'notes'), { recursive: true });
  fs.writeFileSync(path.join(skillsDest, 'notes', 'SKILL.md'), 'authored');

  linkRuntimeSkillsIntoCodexHome(runtimeDir, codexHome);

  const dest = path.join(skillsDest, 'notes');
  expect(fs.lstatSync(dest).isSymbolicLink()).toBe(false);
  expect(fs.readFileSync(path.join(dest, 'SKILL.md'), 'utf8')).toBe('authored');
});

test('is idempotent and repairs a stale symlink', () => {
  const real = addRuntimeSkill('agent-browser');
  const link = path.join(codexHome, 'skills', 'agent-browser');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync('/nonexistent/old/target', link);

  linkRuntimeSkillsIntoCodexHome(runtimeDir, codexHome);
  linkRuntimeSkillsIntoCodexHome(runtimeDir, codexHome); // second run: no throw, same result

  expect(fs.readlinkSync(link)).toBe(fs.realpathSync(real));
});

test('no-ops when the runtime skills dir is absent', () => {
  expect(() => linkRuntimeSkillsIntoCodexHome(path.join(tmp, 'nope'), codexHome)).not.toThrow();
  expect(fs.existsSync(path.join(codexHome, 'skills'))).toBe(false);
});
