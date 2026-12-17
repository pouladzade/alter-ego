import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
} from 'electron';
import type { IpcMainEvent, NativeImage } from 'electron';
import { mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { DesktopCommand, DesktopState } from '@alter-ego/shared';
import { installedVersion, ownVersion, startEngine, watchEngine } from './engine-watch';
import { WindowLog } from './log';
import { canReplace, engineAddress, isOwnPage, isWebLink, shown } from './looks';
import type { Engine } from './looks';

/*
 * The window of alter-ego. It shows the pages of the app that always runs, and an icon near
 * the clock. Nothing works in here: closing or quitting it never stops the clone.
 */

const address = engineAddress(process.env['ALTER_EGO_URL']);
const ROOT = join(__dirname, '..');
const NOT_RUNNING_PAGE = join(ROOT, 'pages', 'not-running.html');
const TALK = { width: 460, height: 520 };

let engine: Engine = 'unknown';
let page: DesktopState | null = null;
let main: BrowserWindow | null = null;
let talk: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

// The look of the icon and the sound of a report must not wait for a click on the page.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.setName('alter-ego');
// The sign-in of the window lies here, so nobody else on this computer may read it.
const own = process.env['ALTER_EGO_WINDOW_DIR'] ?? join(app.getPath('appData'), 'alter-ego-window');
mkdirSync(own, { recursive: true, mode: 0o700 });
app.setPath('userData', own);
const log = new WindowLog(own);
process.on('uncaughtExceptionMonitor', (error) =>
  log.write('error', 'crash', `${error.name}: ${error.message}`, { data: { stack: error.stack } }),
);

if (!app.requestSingleInstanceLock()) {
  // The window that is already there does what was asked.
  app.quit();
} else {
  app.on('second-instance', (_event, args) => act(args));
  app.on('before-quit', () => {
    if (!quitting) log.write('info', 'app', 'The window was quit');
    quitting = true;
  });
  // Parts of Chromium of their own, such as the graphics; the window often goes on without them.
  app.on('child-process-gone', (_event, { type, reason, exitCode, name }) => {
    if (reason !== 'clean-exit') {
      log.write('warn', 'crash', `${name ?? type} ended: ${reason}`, { data: { type, exitCode } });
    }
  });
  // The icon stays when no window is open.
  app.on('window-all-closed', () => undefined);
  void app.whenReady().then(start);
}

function start(): void {
  log.write('info', 'app', `The window starts (${basename(ownVersion)})`, {
    data: { args: process.argv.slice(2), electron: process.versions.electron },
  });
  Menu.setApplicationMenu(null);
  protect();
  main = makeWindow({ width: 1280, height: 900, minWidth: 380, minHeight: 480 });
  tray = new Tray(icon('off'));
  showState();
  ipcMain.on('report', (event, state: DesktopState) => {
    if (event.sender !== main?.webContents || !trusted(event)) return;
    page = state;
    showState();
  });
  ipcMain.on('close-talk', (event) => {
    if (trusted(event)) talk?.hide();
  });
  ipcMain.on('start-engine', (event) => {
    if (trusted(event)) startEngine();
  });
  watchEngine(address, onLook);
  act(process.argv);
}

/** `--hidden` at sign-in, `--talk` from the key, nothing from the icon of the app. */
function act(args: readonly string[]): void {
  if (args.includes('--talk')) openTalk();
  else if (!args.includes('--hidden')) openMain();
}

function onLook(now: Engine): void {
  const before = engine;
  engine = now;
  if (now !== before) {
    log.write(
      now === 'down' ? 'warn' : 'info',
      'engine',
      `The app is ${now === 'up' ? 'running' : 'not running'}`,
    );
  }
  if (now === 'up' && before !== 'up') {
    for (const window of [main, talk]) {
      if (window && !isOwnPage(window.webContents.getURL(), address)) void load(window);
    }
  }
  if (now === 'down' && before === 'unknown' && main) void main.loadFile(NOT_RUNNING_PAGE);
  const inUse = [main, talk].some((w) => w?.isVisible() && w.isFocused());
  const state = shown(engine, page);
  if (canReplace({ own: ownVersion, current: installedVersion() }, { engine, inUse, state })) {
    replace();
    return;
  }
  showState();
}

/** Starts the window of the new version in place of this one. */
function replace(): void {
  const current = installedVersion();
  if (current === null) return;
  log.write('info', 'update', 'Changes to the new version');
  app.relaunch({
    execPath: join(current, 'tools', 'desktop', 'open-window.sh'),
    args: main?.isVisible() ? [] : ['--hidden'],
  });
  quitting = true;
  app.exit(0);
}

function makeWindow(options: Electron.BrowserWindowConstructorOptions): BrowserWindow {
  const window = new BrowserWindow({
    ...options,
    show: false,
    title: 'alter-ego',
    icon: nativeImage.createFromPath(join(ROOT, 'icons', 'app.png')),
    backgroundColor: '#08090d',
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // It reads reports aloud and keeps the icon right while it is hidden.
      backgroundThrottling: false,
    },
  });
  window.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    window.hide();
  });
  return window;
}

async function load(window: BrowserWindow, hash = window === talk ? '#/talk' : ''): Promise<void> {
  // When it does not answer, the next look tries again.
  await window.loadURL(new URL(hash, address).href).catch(() => undefined);
}

function openMain(): void {
  if (!main) return;
  main.show();
  main.focus();
}

/** The first press opens the small window and listens; the next one ends the sentence. */
function openTalk(): void {
  if (engine === 'down') {
    openMain();
    return;
  }
  if (talk === null) {
    talk = makeWindow({ ...TALK, frame: false, resizable: false, skipTaskbar: true });
    talk.setAlwaysOnTop(true, 'floating');
    talk.webContents.on('did-finish-load', () => sendTalk());
    void load(talk);
  } else {
    sendTalk();
  }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  talk.setPosition(
    Math.round(workArea.x + (workArea.width - TALK.width) / 2),
    Math.round(workArea.y + workArea.height - TALK.height - 32),
  );
  talk.show();
  talk.focus();
}

function sendTalk(): void {
  if (talk) send(talk, 'talk');
}

function send(window: BrowserWindow, command: DesktopCommand): void {
  window.webContents.send('command', command);
}

/** Only the app's own pages and our own file may use the bridge. */
function trusted(event: IpcMainEvent): boolean {
  const url = event.senderFrame?.url ?? '';
  return isOwnPage(url, address) || url === pathToFileURL(NOT_RUNNING_PAGE).href;
}

/** The window shows this app and nothing else, and gives it the microphone and nothing else. */
function protect(): void {
  const own = (url: string | undefined): boolean => url !== undefined && isOwnPage(url, address);
  session.defaultSession.setPermissionRequestHandler((_contents, permission, done, details) => {
    const sound = 'mediaTypes' in details && !details.mediaTypes?.includes('video');
    const allowed = permission === 'media' && sound && own(details.requestingUrl);
    if (!allowed) log.write('info', 'permission', `Refused: ${permission}`);
    done(allowed);
  });
  session.defaultSession.setPermissionCheckHandler(
    (_contents, permission, origin) => permission === 'media' && own(origin),
  );
  app.on('web-contents-created', (_event, contents) => {
    contents.on('render-process-gone', (_e, { reason, exitCode }) => {
      log.write('error', 'crash', `A page ended: ${reason}`, {
        data: { exitCode, url: contents.getURL().split('?')[0] },
      });
    });
    contents.on('unresponsive', () => log.write('warn', 'page', 'A page does not respond'));
    contents.on('responsive', () => log.write('info', 'page', 'The page responds again'));
    contents.on('did-fail-load', (_e, code, description, url, mainFrame) => {
      // While the app does not run, this is expected and tried again.
      if (mainFrame) {
        log.write(engine === 'up' ? 'warn' : 'debug', 'page', `Could not load: ${description}`, {
          data: { code, url: url.split('?')[0] },
        });
      }
    });
    contents.on('will-navigate', (event) => {
      if (isOwnPage(event.url, address)) return;
      event.preventDefault();
      if (isWebLink(event.url)) void shell.openExternal(event.url);
    });
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      if (isWebLink(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });
  });
}

const icons = new Map<DesktopState['look'], NativeImage>();
function icon(look: DesktopState['look']): NativeImage {
  let image = icons.get(look);
  if (!image) {
    image = nativeImage.createFromPath(join(ROOT, 'icons', `tray-${look}.png`));
    icons.set(look, image);
  }
  return image;
}

let lastShown = '';
function showState(): void {
  const state = shown(engine, page);
  const key = JSON.stringify([state, engine]);
  // A new menu closes the one that is open.
  if (!tray || key === lastShown) return;
  lastShown = key;
  tray.setImage(icon(state.look));
  tray.setToolTip(`alter-ego: ${state.label}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: state.label, enabled: false },
      { type: 'separator' },
      { label: 'Open', click: openMain },
      { label: 'Talk', enabled: engine === 'up', click: openTalk },
      ...(state.canStop
        ? [{ label: 'Stop the work', click: () => main && send(main, 'stop') }]
        : []),
      ...(engine === 'down' ? [{ label: 'Start', click: startEngine }] : []),
      { type: 'separator' as const },
      { label: 'Quit the window (your clone goes on)', click: () => app.quit() },
    ]),
  );
}
