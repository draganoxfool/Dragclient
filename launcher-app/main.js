'use strict';

const { app, BrowserWindow, Menu, Tray, clipboard, ipcMain, nativeImage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const core = require('./main-core');

const RENDERER = path.join(__dirname, 'renderer');
const SELFTEST = process.argv.includes('--selftest');

const CSP =
  "default-src 'self'; img-src 'self' data: https://textures.minecraft.net; " +
  "style-src 'self'; font-src 'self'; script-src 'self'; connect-src 'self'; " +
  "object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

let mainWindow = null;
let tray = null;
let hiddenForGame = false;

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

function trayIconPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '..', 'icon.ico');
}

function showWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  hiddenForGame = false;
  mainWindow.show();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

function ensureTray() {
  if (tray) return tray;
  const icon = nativeImage.createFromPath(trayIconPath());
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon);
  tray.setToolTip('Drag Client');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Drag Client', click: showWindow },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
  tray.on('click', showWindow);
  tray.on('double-click', showWindow);
  return tray;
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
ipcMain.handle('shell:open-logs', async () => {
  const logs = core._paths().instanceLogs;
  fs.mkdirSync(logs, { recursive: true });
  const error = await shell.openPath(logs);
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

    // While Minecraft runs, get out of the way: hide to the tray and come back on exit.
    core.onStatus((next) => {
      if (next.state === 'playing') {
        ensureTray();
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
          hiddenForGame = true;
          mainWindow.hide();
        }
      } else if ((next.state === 'idle' || next.state === 'error') && hiddenForGame) {
        showWindow();
      }
    });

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
