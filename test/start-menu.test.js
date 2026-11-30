'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { APP_ID, SHORTCUT_NAME, ensureStartMenuShortcut, wantsVisibleLaunch } = require('../src/start-menu');

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'messages-tray-shortcut-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'Messages-Tray-1.0.7.exe');
  fs.writeFileSync(target, '');
  const programs = path.join(root, 'Programs'), writes = [];
  const shell = {
    readShortcutLink: file => JSON.parse(fs.readFileSync(file, 'utf8')),
    writeShortcutLink: (file, operation, options) => {
      writes.push({ file, operation, options });
      fs.writeFileSync(file, JSON.stringify(options)); return true;
    }
  };
  return { root, target, programs, writes, shell, options: { app: { isPackaged: true }, shell, platform: 'win32',
    env: {}, executable: target, getProgramsDirectory: async () => programs } };
}

test('development and non-Windows launches do not create real Start menu entries', async t => {
  const f = fixture(t);
  assert.equal((await ensureStartMenuShortcut({ ...f.options, app: { isPackaged: false } })).status, 'skipped');
  assert.equal((await ensureStartMenuShortcut({ ...f.options, platform: 'linux' })).status, 'skipped');
  assert.equal(f.writes.length, 0); assert.equal(fs.existsSync(f.programs), false);
});
test('portable shortcuts use the original EXE, stable icon, and explicit visible-launch flag', async t => {
  const f = fixture(t);
  const result = await ensureStartMenuShortcut({ ...f.options, env: { PORTABLE_EXECUTABLE_FILE: f.target }, executable: path.join(f.root, 'temporary-extraction', 'Messages Tray.exe') });
  assert.equal(result.status, 'created');
  const written = f.writes[0].options;
  assert.equal(written.target, f.target); assert.equal(written.icon, f.target);
  assert.equal(written.cwd, f.root); assert.equal(written.args, '--show');
  assert.equal(written.appUserModelId, APP_ID);
  assert.equal(path.basename(result.path), SHORTCUT_NAME);
});
test('unpacked builds use their installed process executable', async t => {
  const f = fixture(t);
  const result = await ensureStartMenuShortcut(f.options);
  assert.equal(result.target, f.target);
});
test('an unchanged shortcut is not rewritten on every launch', async t => {
  const f = fixture(t);
  await ensureStartMenuShortcut(f.options);
  assert.equal((await ensureStartMenuShortcut(f.options)).status, 'unchanged');
  assert.equal(f.writes.length, 1);
});
test('an older owned shortcut is repaired after an upgrade or move', async t => {
  const f = fixture(t);
  fs.mkdirSync(f.programs);
  fs.writeFileSync(path.join(f.programs, SHORTCUT_NAME), JSON.stringify({ target: path.join(f.root, 'Messages-Tray-1.0.6.exe'), appUserModelId: APP_ID }));
  assert.equal((await ensureStartMenuShortcut(f.options)).status, 'updated');
  assert.equal(f.writes[0].operation, 'update');
  assert.equal(f.writes[0].options.target, f.target);
});
test('recognizes an earlier manually created Messages Tray shortcut', async t => {
  const f = fixture(t);
  fs.mkdirSync(f.programs);
  fs.writeFileSync(path.join(f.programs, SHORTCUT_NAME), JSON.stringify({ target: path.join(f.root, 'Messages Tray.exe') }));
  assert.equal((await ensureStartMenuShortcut(f.options)).status, 'updated');
});
test('an unrelated shortcut is left intact even if its display name matches', async t => {
  const f = fixture(t);
  fs.mkdirSync(f.programs);
  const file = path.join(f.programs, SHORTCUT_NAME), existing = JSON.stringify({ target: 'C:\\Windows\\notepad.exe' });
  fs.writeFileSync(file, existing);
  assert.equal((await ensureStartMenuShortcut(f.options)).status, 'conflict');
  assert.equal(fs.readFileSync(file, 'utf8'), existing); assert.equal(f.writes.length, 0);
});
test('a missing original download is not replaced with a temporary shortcut target', async t => {
  const f = fixture(t); fs.unlinkSync(f.target);
  await assert.rejects(ensureStartMenuShortcut(f.options), /no longer available/);
  assert.equal(f.writes.length, 0);
});
test('only the explicit Start menu launch flag requests a visible window', () => {
  assert.equal(wantsVisibleLaunch(['Messages Tray.exe', '--show']), true);
  assert.equal(wantsVisibleLaunch(['Messages Tray.exe']), false);
});
