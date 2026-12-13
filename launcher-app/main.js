'use strict';

const { app, BrowserWindow, Menu, clipboard, ipcMain, session, shell } = require('electron');
const path = require('node:path');

const core = require('./main-core');

const RENDERER = path.join(__dirname, 'renderer');
const SELFTEST = process.argv.includes('--selftest');

const CSP =
  "default-src 'self'; img-src 'self' data: https://textures.minecraft.net; " +
  "style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

let mainWindow = null;

function hardenSession() {
  const ses = session.defaultSession;
  ses.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        'Content-Security-Policy': [CSP],
      },
    });
  });
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1120,
    height: 700,
    minWidth: 900,
    minHeight: 560,
    frame: false,
    transparent: true,
    backgroundColor: '#000000',
    show: false,
    resizable: true,
    maximizable: true,
    fullscreenable: false,
    autoHideMenuBar: true,
    title: 'Drag Client',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: false,
      spellcheck: false,
      backgroundThrottling: false,
      additionalArguments: SELFTEST ? ['--drag-selftest'] : [],
    },
  });

  win.setMenuBarVisibility(false);

  win.once('ready-to-show', () => {
    win.show();
    if (process.argv.includes('--dev')) win.webContents.openDevTools({ mode: 'detach' });
  });

  // No navigation away from the bundled renderer, no popups, no webviews.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.on('will-attach-webview', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  win.loadFile(path.join(RENDERER, 'index.html'));

  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null;
  });

  return win;
}

ipcMain.on('win:minimize', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.minimize();
});
ipcMain.on('win:maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (win.isMaximized()) win.unmaximize();
  else win.maximize();
});
ipcMain.on('win:close', (event) => {
  BrowserWindow.fromWebContents(event.sender)?.close();
});
ipcMain.on('win:zoom', (event, factor) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  const value = Number(factor);
  if (Number.isFinite(value) && value >= 0.5 && value <= 2) {
    win.webContents.setZoomFactor(value);
  }
});
ipcMain.handle('clipboard:write', (_event, text) => {
  clipboard.writeText(String(text ?? ''));
});
ipcMain.handle('shell:open-folder', async () => {
  const target = core.folder() || path.join(app.getPath('appData'), '.dragclient');
  const error = await shell.openPath(target);
  return error || null;
});

// Only one launcher instance talks to the game directory at a time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    hardenSession();
    core.init();
    core.register(() => mainWindow);
    mainWindow = createWindow();

    if (process.argv.includes('--smoke')) {
      // Developer check for the real IPC path: print the API state and quit.
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const value = await mainWindow.webContents.executeJavaScript('window.drag.state.get()', true);
          console.log(JSON.stringify(value));
          app.exit(0);
        } catch (error) {
          console.error('smoke failed:', error.message);
          app.exit(1);
        }
      });
      return;
    }

    if (SELFTEST) {
      const { runSelftest } = require('./selftest');
      try {
        await runSelftest(mainWindow);
        app.exit(0);
      } catch (error) {
        console.error('selftest failed:', error);
        app.exit(1);
      }
    }
  });

  app.on('window-all-closed', () => app.quit());

  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}
