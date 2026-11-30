'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);

const APP_ID = 'local.messages.tray';
const SHORTCUT_NAME = 'Google Messages Tray.lnk';

async function windowsProgramsDirectory() {
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe');
  const { stdout } = await execFile(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command',
    "[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); [Environment]::GetFolderPath('Programs')"],
  { windowsHide: true, timeout: 8000, maxBuffer: 32768, encoding: 'utf8' });
  const directory = stdout.trim();
  if (!path.isAbsolute(directory)) throw new Error('Windows Start menu folder could not be resolved');
  return directory;
}

function wantsVisibleLaunch(argv = process.argv) { return argv.includes('--show'); }

async function ensureStartMenuShortcut({ app, shell, platform = process.platform, env = process.env,
  executable = process.execPath, getProgramsDirectory = windowsProgramsDirectory }) {
  if (platform !== 'win32' || !app.isPackaged) return { status: 'skipped' };
  // Portable Electron runs from a disposable extraction directory. The shortcut
  // must launch the original download, not the extracted process.execPath.
  const target = env.PORTABLE_EXECUTABLE_FILE || executable;
  if (!path.isAbsolute(target) || !fs.existsSync(target)) throw new Error('The app executable is no longer available for the Start menu shortcut');
  const programs = await getProgramsDirectory();
  if (!path.isAbsolute(programs)) throw new Error('Invalid Start menu folder');
  fs.mkdirSync(programs, { recursive: true });
  const shortcutPath = path.join(programs, SHORTCUT_NAME);
  const options = { target, cwd: path.dirname(target), args: '--show', icon: target, iconIndex: 0,
    appUserModelId: APP_ID, description: 'Google Messages for Windows: SMS notifications, verification-code copying, and system tray access.' };
  let operation = 'create';
  if (fs.existsSync(shortcutPath)) {
    let current;
    try { current = shell.readShortcutLink(shortcutPath); } catch { return { status: 'conflict', path: shortcutPath }; }
    const recognizedName = /^Messages[- ]Tray(?:-\d+\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?)?\.exe$/i.test(path.basename(current.target || ''));
    // Migrate earlier manual shortcuts, but never replace another application's
    // shortcut just because a user gave it the same display name.
    if (current.appUserModelId ? current.appUserModelId !== APP_ID : !recognizedName) return { status: 'conflict', path: shortcutPath };
    if (Object.entries(options).every(([key, value]) => current[key] === value)) return { status: 'unchanged', path: shortcutPath, target };
    operation = 'update';
  }
  if (!shell.writeShortcutLink(shortcutPath, operation, options)) throw new Error('Windows could not save the Start menu shortcut');
  return { status: operation === 'create' ? 'created' : 'updated', path: shortcutPath, target };
}

module.exports = { APP_ID, SHORTCUT_NAME, ensureStartMenuShortcut, wantsVisibleLaunch };
