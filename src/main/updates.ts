import { app, BrowserWindow, ipcMain } from 'electron';
import { autoUpdater, UpdateCheckResult, ProgressInfo } from 'electron-updater';

// Basic updater state to share with renderer
export type UpdaterState = {
  version: string;
  checking: boolean;
  available: boolean;
  downloaded: boolean;
  downloadProgress?: ProgressInfo;
  error?: string;
  info?: any;
};

let mainWindow: BrowserWindow | null = null;
let intervalId: NodeJS.Timeout | null = null;
let state: UpdaterState = {
  version: app.getVersion(),
  checking: false,
  available: false,
  downloaded: false,
};

function emitToRenderer(channel: string, payload?: any) {
  try { mainWindow?.webContents.send(channel, payload); } catch {}
}

export function getUpdaterState(): UpdaterState {
  return { ...state };
}

export function configureFeed(feedUrl?: string) {
  try {
    if (feedUrl) {
      // Generic provider feed
      autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl } as any);
    }
  } catch (e:any) {
  try { console.error('Failed to set feed URL', e); } catch {}
  }
}

export function initAutoUpdater(win: BrowserWindow, opts?: { auto?: boolean; intervalMinutes?: number; allowPrerelease?: boolean }) {
  mainWindow = win;
  try { (autoUpdater.logger as any) = console; } catch {}
  autoUpdater.autoDownload = true;
  autoUpdater.allowPrerelease = !!opts?.allowPrerelease;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    state.checking = true; state.error = undefined; emitToRenderer('updates:checking');
  });
  autoUpdater.on('update-available', (info) => {
    state.checking = false; state.available = true; state.info = info; emitToRenderer('updates:available', info);
  });
  autoUpdater.on('update-not-available', (info) => {
    state.checking = false; state.available = false; state.info = info; emitToRenderer('updates:not-available', info);
  });
  autoUpdater.on('error', (err) => {
    state.checking = false; state.error = String(err?.message || err); emitToRenderer('updates:error', state.error);
  });
  autoUpdater.on('download-progress', (p) => {
    state.downloadProgress = p; emitToRenderer('updates:progress', p);
  });
  autoUpdater.on('update-downloaded', (info) => {
    state.downloaded = true; emitToRenderer('updates:downloaded', info);
    // We rely on autoInstallOnAppQuit; renderer can also call quitAndInstall
  });

  if (opts?.auto !== false) {
    // Initial check after startup
    setTimeout(() => { void safeCheck(); }, 5_000);
    // Periodic checks (default 4 hours)
    const mins = opts?.intervalMinutes ?? 240;
    intervalId = setInterval(() => { void safeCheck(); }, mins * 60 * 1000);
  }

  // IPC wiring for manual control
  ipcMain.handle('updates:getState', () => getUpdaterState());
  ipcMain.handle('updates:getVersion', () => app.getVersion());
  ipcMain.handle('updates:check', async () => safeCheck());
  ipcMain.handle('updates:download', async () => { try { await autoUpdater.downloadUpdate(); return true; } catch { return false; } });
  ipcMain.handle('updates:quitAndInstall', () => { try { autoUpdater.quitAndInstall(); return true; } catch { return false; } });
}

async function safeCheck(): Promise<UpdateCheckResult | null> {
  try {
    state.checking = true; emitToRenderer('updates:checking');
    const res = await autoUpdater.checkForUpdates();
    return res;
  } catch (e:any) {
    state.checking = false; state.error = String(e?.message || e);
    emitToRenderer('updates:error', state.error);
    return null;
  }
}

export function disposeAutoUpdater() {
  if (intervalId) { clearInterval(intervalId); intervalId = null; }
}
