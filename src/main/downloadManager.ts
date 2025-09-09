import { app, BrowserWindow, ipcMain, session, shell, dialog } from 'electron';
import path from 'path';
import fs from 'fs';
import { getActiveSettings } from './ipc';

function tDownload(key: 'downloadComplete'|'downloaded', vars?: Record<string,string>) {
  try {
    const s = getActiveSettings();
    const sel = (s.language || 'system');
    const lang = (sel === 'system' ? (app.getLocale() || 'en') : sel).toLowerCase();
    const base = lang.split('-')[0];
    const dict: Record<string, { downloadComplete: string; downloaded: string }> = {
      en: { downloadComplete: 'Download Complete', downloaded: '{{name}} has been downloaded' },
      es: { downloadComplete: 'Descarga completada', downloaded: '{{name}} se ha descargado' },
      fr: { downloadComplete: 'Téléchargement terminé', downloaded: '{{name}} a été téléchargé' },
      de: { downloadComplete: 'Download abgeschlossen', downloaded: '{{name}} wurde heruntergeladen' },
      pt: { downloadComplete: 'Download concluído', downloaded: '{{name}} foi baixado' },
      it: { downloadComplete: 'Download completato', downloaded: '{{name}} è stato scaricato' },
      nl: { downloadComplete: 'Download voltooid', downloaded: '{{name}} is gedownload' },
      pl: { downloadComplete: 'Pobieranie zakończone', downloaded: 'Pobrano plik {{name}}' },
      ru: { downloadComplete: 'Загрузка завершена', downloaded: '{{name}} загружен' },
      ja: { downloadComplete: 'ダウンロード完了', downloaded: '{{name}} をダウンロードしました' },
      ko: { downloadComplete: '다운로드 완료', downloaded: '{{name}}이(가) 다운로드되었습니다' },
      th: { downloadComplete: 'ดาวน์โหลดเสร็จสิ้น', downloaded: 'ดาวน์โหลด {{name}} แล้ว' },
      vi: { downloadComplete: 'Tải xuống hoàn tất', downloaded: 'Đã tải xuống {{name}}' },
      id: { downloadComplete: 'Unduhan selesai', downloaded: '{{name}} telah diunduh' },
      ro: { downloadComplete: 'Descărcare finalizată', downloaded: '{{name}} a fost descărcat' },
      tr: { downloadComplete: 'İndirme Tamamlandı', downloaded: '{{name}} indirildi' },
      hi: { downloadComplete: 'डाउनलोड पूर्ण', downloaded: '{{name}} डाउनलोड हो गया है' },
      bn: { downloadComplete: 'ডাউনলোড সম্পূর্ণ', downloaded: '{{name}} ডাউনলোড হয়েছে' },
      'zh-cn': { downloadComplete: '下载完成', downloaded: '{{name}} 已下载' },
      'zh-tw': { downloadComplete: '下載完成', downloaded: '{{name}} 已下載' },
    };
    const d = dict[lang] || dict[base] || dict.en;
    const raw = d[key];
    return raw.replace(/\{\{(\w+)\}\}/g, (_m, k) => (vars?.[k] ?? ''));
  } catch {
    if (key === 'downloadComplete') return 'Download Complete';
    return (vars?.name ? `${vars.name} has been downloaded` : 'Downloaded');
  }
}

export type DownloadItem = {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';
  speed: number;
  percentComplete: number;
  startTime: number;
  endTime?: number;
  mimeType: string;
  canResume: boolean;
  isPaused: boolean;
};

let mainWindow: BrowserWindow | null = null;
let activeDownloads = new Map<string, { item: Electron.DownloadItem; metadata: DownloadItem }>();
let downloadHistory: DownloadItem[] = [];

function generateDownloadId(): string {
  return `dl_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatSpeed(bytesPerSecond: number): string {
  return formatBytes(bytesPerSecond) + '/s';
}

function estimateTimeRemaining(receivedBytes: number, totalBytes: number, speed: number): string {
  if (speed === 0 || totalBytes === 0) return 'Unknown';
  const remainingBytes = totalBytes - receivedBytes;
  const secondsRemaining = remainingBytes / speed;
  
  if (secondsRemaining < 60) return `${Math.ceil(secondsRemaining)}s`;
  if (secondsRemaining < 3600) return `${Math.ceil(secondsRemaining / 60)}m`;
  return `${Math.ceil(secondsRemaining / 3600)}h`;
}

function emitToRenderer(channel: string, payload?: any) {
  try {
    mainWindow?.webContents.send(channel, payload);
  } catch {}
}

function saveDownloadHistory() {
  try {
    const userDataPath = app.getPath('userData');
    const historyPath = path.join(userDataPath, 'download-history.json');
    fs.writeFileSync(historyPath, JSON.stringify(downloadHistory, null, 2));
  } catch {}
}

function loadDownloadHistory() {
  try {
    const userDataPath = app.getPath('userData');
    const historyPath = path.join(userDataPath, 'download-history.json');
    if (fs.existsSync(historyPath)) {
      const data = fs.readFileSync(historyPath, 'utf8');
      downloadHistory = JSON.parse(data);
    }
  } catch {
    downloadHistory = [];
  }
}

export function initDownloadManager(win: BrowserWindow) {
  mainWindow = win;
  loadDownloadHistory();

  // Handle download events
  session.defaultSession.on('will-download', (event, item, webContents) => {
    const id = generateDownloadId();
    const settings = getActiveSettings();
    const downloadDir = settings.downloadsDir || app.getPath('downloads');
    
    // Ensure download directory exists
    try {
      if (!fs.existsSync(downloadDir)) {
        fs.mkdirSync(downloadDir, { recursive: true });
      }
    } catch {}

    // Set save path
    const filename = item.getFilename();
    const savePath = path.join(downloadDir, filename);
    item.setSavePath(savePath);

    // Create download metadata
    const downloadMetadata: DownloadItem = {
      id,
      filename,
      url: item.getURL(),
      savePath,
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      speed: 0,
      percentComplete: 0,
      startTime: Date.now(),
      mimeType: item.getMimeType(),
      canResume: false,
      isPaused: false,
    };

    // Store active download
    activeDownloads.set(id, { item, metadata: downloadMetadata });

    // Add to history
    downloadHistory.unshift(downloadMetadata);
    if (downloadHistory.length > 100) {
      downloadHistory = downloadHistory.slice(0, 100); // Keep only latest 100
    }

    // Emit download started
    emitToRenderer('download:started', downloadMetadata);

    // Handle download updates
    item.on('updated', (event, state) => {
      const metadata = activeDownloads.get(id)?.metadata;
      if (!metadata) return;

      metadata.receivedBytes = item.getReceivedBytes();
      metadata.totalBytes = item.getTotalBytes();
      metadata.speed = item.getCurrentBytesPerSecond();
      metadata.percentComplete = item.getPercentComplete();
      metadata.state = state as any;
      metadata.canResume = item.canResume();
      metadata.isPaused = item.isPaused();

      // Update history
      const historyIndex = downloadHistory.findIndex(d => d.id === id);
      if (historyIndex >= 0) {
        downloadHistory[historyIndex] = { ...metadata };
      }

      emitToRenderer('download:progress', {
        ...metadata,
        formattedSpeed: formatSpeed(metadata.speed),
        formattedReceived: formatBytes(metadata.receivedBytes),
        formattedTotal: formatBytes(metadata.totalBytes),
        timeRemaining: estimateTimeRemaining(metadata.receivedBytes, metadata.totalBytes, metadata.speed),
      });
    });

    // Handle download completion
    item.once('done', (event, state) => {
      const metadata = activeDownloads.get(id)?.metadata;
      if (!metadata) return;

      metadata.state = state as any;
      metadata.endTime = Date.now();
      metadata.receivedBytes = item.getReceivedBytes();
      metadata.percentComplete = state === 'completed' ? 100 : metadata.percentComplete;

      // Update history
      const historyIndex = downloadHistory.findIndex(d => d.id === id);
      if (historyIndex >= 0) {
        downloadHistory[historyIndex] = { ...metadata };
      }

      // Save history to disk
      saveDownloadHistory();

      // Remove from active downloads
      activeDownloads.delete(id);

      emitToRenderer('download:completed', {
        ...metadata,
        formattedReceived: formatBytes(metadata.receivedBytes),
        formattedTotal: formatBytes(metadata.totalBytes),
      });

      // Show notification for completed downloads
  if (state === 'completed') {
        try {
          // You could add a native notification here if desired
          emitToRenderer('download:notification', {
            type: 'success',
    title: tDownload('downloadComplete'),
    message: tDownload('downloaded', { name: filename }),
            downloadId: id,
          });
        } catch {}
      }
    });
  });

  // IPC handlers for download management
  ipcMain.handle('downloads:getActive', () => {
    return Array.from(activeDownloads.values()).map(({ metadata }) => ({
      ...metadata,
      formattedSpeed: formatSpeed(metadata.speed),
      formattedReceived: formatBytes(metadata.receivedBytes),
      formattedTotal: formatBytes(metadata.totalBytes),
      timeRemaining: estimateTimeRemaining(metadata.receivedBytes, metadata.totalBytes, metadata.speed),
    }));
  });

  ipcMain.handle('downloads:getHistory', () => {
    return downloadHistory.map(item => ({
      ...item,
      formattedReceived: formatBytes(item.receivedBytes),
      formattedTotal: formatBytes(item.totalBytes),
    }));
  });

  ipcMain.handle('downloads:pause', (event, downloadId: string) => {
    const download = activeDownloads.get(downloadId);
    if (download) {
      try {
        download.item.pause();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('downloads:resume', (event, downloadId: string) => {
    const download = activeDownloads.get(downloadId);
    if (download) {
      try {
        download.item.resume();
        return true;
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('downloads:cancel', (event, downloadId: string) => {
    const download = activeDownloads.get(downloadId);
    if (download) {
      try {
        download.item.cancel();
        activeDownloads.delete(downloadId);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('downloads:openFile', (event, downloadId: string) => {
    const item = downloadHistory.find(d => d.id === downloadId);
    if (item && item.state === 'completed') {
      try {
        shell.openPath(item.savePath);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('downloads:showInFolder', (event, downloadId: string) => {
    const item = downloadHistory.find(d => d.id === downloadId);
    if (item && item.state === 'completed') {
      try {
        shell.showItemInFolder(item.savePath);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  });

  ipcMain.handle('downloads:remove', (event, downloadId: string) => {
    const index = downloadHistory.findIndex(d => d.id === downloadId);
    if (index >= 0) {
      downloadHistory.splice(index, 1);
      saveDownloadHistory();
      return true;
    }
    return false;
  });

  ipcMain.handle('downloads:clearCompleted', () => {
    downloadHistory = downloadHistory.filter(d => d.state === 'progressing' || activeDownloads.has(d.id));
    saveDownloadHistory();
    return true;
  });

  ipcMain.handle('downloads:openDownloadsFolder', () => {
    const settings = getActiveSettings();
    const downloadDir = settings.downloadsDir || app.getPath('downloads');
    try {
      shell.openPath(downloadDir);
      return true;
    } catch {
      return false;
    }
  });
}

export function getActiveDownloadsCount(): number {
  return activeDownloads.size;
}

export function hasActiveDownloads(): boolean {
  return activeDownloads.size > 0;
}
