import { contextBridge, ipcRenderer } from 'electron';

export const kymera = {
  getSearchEngine: async (): Promise<string> => ipcRenderer.invoke('settings:getSearchEngine'),
  setSearchEngine: async (url: string): Promise<string> => ipcRenderer.invoke('settings:setSearchEngine', url),
  getWebviewPreloadPath: async (): Promise<string> => ipcRenderer.invoke('get:webviewPreloadPath'),
  getSettings: async () => ipcRenderer.invoke('settings:get'),
  saveSettings: async (partial: any) => ipcRenderer.invoke('settings:save', partial),
  clearBrowsingData: async (what: 'cache' | 'cookies' | 'storage' | 'all') => ipcRenderer.invoke('settings:clearBrowsingData', what),
  resetSettings: async () => ipcRenderer.invoke('settings:reset'),
  pickDownloadsDir: async (): Promise<string|null> => ipcRenderer.invoke('settings:pickDownloadsDir'),
  openPath: async (p: string): Promise<boolean> => ipcRenderer.invoke('system:openPath', p),
  // Browsing data backend (local-only)
  bd: {
    getCacheSize: async (): Promise<number> => ipcRenderer.invoke('bd:getCacheSize'),
    clearCache: async (): Promise<boolean> => ipcRenderer.invoke('bd:clearCache'),
    listCookies: async (filter?: any): Promise<any[]> => ipcRenderer.invoke('bd:listCookies', filter || {}),
    setCookie: async (cookie: any): Promise<boolean> => ipcRenderer.invoke('bd:setCookie', cookie),
    removeCookie: async (url: string, name: string): Promise<boolean> => ipcRenderer.invoke('bd:removeCookie', url, name),
    exportAll: async (): Promise<any> => ipcRenderer.invoke('bd:exportAll'),
    importCookies: async (filePath?: string): Promise<number> => ipcRenderer.invoke('bd:importCookies', filePath),
  },
  // Local password vault
  vault: {
    status: async () => ipcRenderer.invoke('vault:status'),
    create: async (master: string) => ipcRenderer.invoke('vault:create', master),
    unlock: async (master: string) => ipcRenderer.invoke('vault:unlock', master),
    lock: async () => ipcRenderer.invoke('vault:lock'),
    list: async () => ipcRenderer.invoke('vault:list'),
    getForOrigin: async (origin: string) => ipcRenderer.invoke('vault:getForOrigin', origin),
    addOrUpdate: async (entry: { id?: string; origin: string; username: string; password: string }) => ipcRenderer.invoke('vault:addOrUpdate', entry),
    remove: async (id: string) => ipcRenderer.invoke('vault:remove', id),
    persist: async (master: string) => ipcRenderer.invoke('vault:persist', master),
    changeMaster: async (oldPass: string, newPass: string) => ipcRenderer.invoke('vault:changeMaster', oldPass, newPass),
  },
  // Window controls
  winMinimize: async (): Promise<boolean> => ipcRenderer.invoke('win:minimize'),
  winMaximizeOrRestore: async (): Promise<boolean> => ipcRenderer.invoke('win:maximizeOrRestore'),
  winIsMaximized: async (): Promise<boolean> => ipcRenderer.invoke('win:isMaximized'),
  winClose: async (): Promise<boolean> => ipcRenderer.invoke('win:close'),
  // Bookmarks helpers (thin wrappers over settings)
  getBookmarks: async (): Promise<Array<{ id: string; title: string; url: string }>> => {
    const s = await ipcRenderer.invoke('settings:get');
    return (s?.bookmarks || []) as any;
  },
  saveBookmarks: async (items: Array<{ id: string; title: string; url: string }>) => {
    const s = await ipcRenderer.invoke('settings:save', { bookmarks: items });
    return s?.bookmarks || [];
  },
  // History helpers
  getHistory: async (): Promise<Array<{ id: string; title: string; url: string; ts: number }>> => {
    const s = await ipcRenderer.invoke('settings:get');
    return (s?.history || []) as any;
  },
  saveHistory: async (items: Array<{ id: string; title: string; url: string; ts: number }>) => {
    const s = await ipcRenderer.invoke('settings:save', { history: items });
    return s?.history || [];
  },
  // Security APIs
  allowInsecureForUrl: async (url: string): Promise<boolean> => ipcRenderer.invoke('security:allowInsecureForUrl', url),
  clearPartition: async (partition: string): Promise<boolean> => ipcRenderer.invoke('session:clearPartition', partition),
  getSslInfo: async (url: string): Promise<any> => ipcRenderer.invoke('security:getSslInfo', url),
  getAllowedInsecureHosts: async (): Promise<string[]> => ipcRenderer.invoke('security:getAllowedInsecureHosts'),
  clearAllowedInsecureHosts: async (): Promise<boolean> => ipcRenderer.invoke('security:clearAllowedInsecureHosts'),
  // Logger APIs
  logger: {
    getRecentLogs: async (count?: number) => ipcRenderer.invoke('logger:getRecentLogs', count),
    setLevel: async (level: 'debug'|'info'|'warn'|'error') => ipcRenderer.invoke('logger:setLevel', level),
    clearLogs: async () => ipcRenderer.invoke('logger:clearLogs'),
  },
  updates: {
    getState: async () => ipcRenderer.invoke('updates:getState'),
    getVersion: async () => ipcRenderer.invoke('updates:getVersion'),
    check: async () => ipcRenderer.invoke('updates:check'),
    download: async () => ipcRenderer.invoke('updates:download'),
    quitAndInstall: async () => ipcRenderer.invoke('updates:quitAndInstall'),
    on: (event: 'checking'|'available'|'not-available'|'progress'|'downloaded'|'error', cb: (...args:any[])=>void) => {
      ipcRenderer.on(`updates:${event}`, (_e, payload) => cb(payload));
      return () => ipcRenderer.removeAllListeners(`updates:${event}`);
    }
  },
  // Downloads API
  downloads: {
    getActive: async () => ipcRenderer.invoke('downloads:getActive'),
    getHistory: async () => ipcRenderer.invoke('downloads:getHistory'),
    pause: async (downloadId: string) => ipcRenderer.invoke('downloads:pause', downloadId),
    resume: async (downloadId: string) => ipcRenderer.invoke('downloads:resume', downloadId),
    cancel: async (downloadId: string) => ipcRenderer.invoke('downloads:cancel', downloadId),
    openFile: async (downloadId: string) => ipcRenderer.invoke('downloads:openFile', downloadId),
    showInFolder: async (downloadId: string) => ipcRenderer.invoke('downloads:showInFolder', downloadId),
    remove: async (downloadId: string) => ipcRenderer.invoke('downloads:remove', downloadId),
    clearCompleted: async () => ipcRenderer.invoke('downloads:clearCompleted'),
    openDownloadsFolder: async () => ipcRenderer.invoke('downloads:openDownloadsFolder'),
    on: (event: 'started'|'progress'|'completed'|'notification', cb: (...args:any[])=>void) => {
      ipcRenderer.on(`download:${event}`, (_e, payload) => cb(payload));
      return () => ipcRenderer.removeAllListeners(`download:${event}`);
    }
  },
  // Site notifications integration (renderer can request permission state or forward from webviews)
  notifications: {
    // Renderer-level helper to display a native notification respecting settings
  show: async (title: string, options?: { body?: string; silent?: boolean; icon?: string; origin?: string; id?: string }) => ipcRenderer.invoke('system:notify', { title, options, origin: options?.origin, id: options?.id }),
  history: async () => ipcRenderer.invoke('system:notifications:getHistory'),
  },
  // Bluetooth helpers: the renderer listens for select/pairing requests and responds
  bluetooth: {
    onSelectRequest: (cb: (payload: { devices: Array<{ deviceId: string; deviceName: string }> }) => void) => {
      ipcRenderer.on('bluetooth:select-request', (_e, payload) => cb(payload));
      return () => ipcRenderer.removeAllListeners('bluetooth:select-request');
    },
    chooseDevice: (deviceId?: string) => {
  ipcRenderer.send('bluetooth:select', { deviceId });
    },
    cancelSelect: () => {
  ipcRenderer.send('bluetooth:cancel');
    },
    onPairingRequest: (cb: (details: any) => void) => {
      ipcRenderer.on('bluetooth:pairing-request', (_e, details) => cb(details));
      return () => ipcRenderer.removeAllListeners('bluetooth:pairing-request');
    },
    respondPairing: (response: { confirmed: boolean; pin?: string | null }) => {
      ipcRenderer.send('bluetooth:pairing-response', response);
    }
  },
  // Clipboard API (main-process mediated for security)
  clipboard: {
    readText: async (): Promise<string> => ipcRenderer.invoke('clipboard:readText'),
    writeText: async (text: string): Promise<boolean> => ipcRenderer.invoke('clipboard:writeText', text),
    readHTML: async (): Promise<string> => ipcRenderer.invoke('clipboard:readHTML'),
    writeHTML: async (html: string): Promise<boolean> => ipcRenderer.invoke('clipboard:writeHTML', html),
    readImageDataUrl: async (): Promise<string|null> => ipcRenderer.invoke('clipboard:readImage'),
    writeImageDataUrl: async (dataUrl: string): Promise<boolean> => ipcRenderer.invoke('clipboard:writeImage', dataUrl),
  },
  // Print helpers
  print: {
    // Directly trigger system dialog on active webview handled in renderer; this is a stub for future enhancements
    toPdfDataUrl: async (targetUrl: string): Promise<string|null> => ipcRenderer.invoke('print:toPdfDataUrl', targetUrl)
  },
  // DevTools helpers
  devtools: {
    toggleWebview: async (webContentsId: number): Promise<boolean> => ipcRenderer.invoke('devtools:toggleWebview', webContentsId)
  }
};

contextBridge.exposeInMainWorld('kymera', kymera);

export type KymeraApi = typeof kymera;

// Forward main-process 'open-view-source' events to the renderer via postMessage
ipcRenderer.on('open-view-source', (_event, url: string) => {
  try {
    window.postMessage({ __kymera: true, type: 'open-view-source', url }, '*');
  } catch {
    /* noop */
  }
});

// Request from main to open page source; if no URL provided, ask renderer to use active tab
ipcRenderer.on('request-open-view-source', (_event, url?: string) => {
  try {
    if (url) {
      window.postMessage({ __kymera: true, type: 'open-view-source', url }, '*');
      return;
    }
    // Ask the renderer to resolve from active tab
    window.postMessage({ __kymera: true, type: 'open-view-source:active' }, '*');
  } catch { /* noop */ }
});

// Forward maximize state changes to the renderer
ipcRenderer.on('win:isMaximized', (_event, value: boolean) => {
  try {
    window.postMessage({ __kymera: true, type: 'win:isMaximized', value: !!value }, '*');
  } catch { /* noop */ }
});

// Forward geolocation prompt requests to renderer
ipcRenderer.on('geo:prompt', (_event, payload) => {
  try {
    window.postMessage({ __kymera: true, type: 'geo:prompt', origin: (payload||{}).origin || '' }, '*');
  } catch { /* noop */ }
});

ipcRenderer.on('notifications:clicked', (_event, payload) => {
  try {
    window.postMessage({ __kymera: true, type: 'notification:clicked', payload }, '*');
  } catch { /* noop */ }
});

// Forward print preview request from main (context menu) to renderer
ipcRenderer.on('print:preview', (_event, payload) => {
  try {
    window.postMessage({ __kymera: true, type: 'print:preview', url: (payload||{}).url || '' }, '*');
  } catch { /* noop */ }
});

ipcRenderer.on('devtools:toggle', (_event, payload) => {
  try {
    window.postMessage({ __kymera: true, type: 'devtools:toggle', payload }, '*');
  } catch { /* noop */ }
});

// Popup prompt forwarding
ipcRenderer.on('popup:prompt', (_event, payload) => {
  try {
    window.postMessage({ __kymera: true, type: 'popup:prompt', origin: (payload||{}).origin || '', url: (payload||{}).url || '' }, '*');
  } catch { /* noop */ }
});

// Listen for renderer-initiated language changes and notify main to rebuild menus/OS surfaces
window.addEventListener('message', (ev: MessageEvent) => {
  try {
    const data: any = (ev as any).data || {};
    if (!data || !data.__kymera) return;
    if (data.type === 'i18n:changed') {
      const language = String(data.language || 'system');
      ipcRenderer.send('i18n:changed', language);
    }
    if (data.type === 'geo:decision') {
      try { ipcRenderer.send('geo:response', { allow: !!data.allow, origin: data.origin }); } catch {}
    }
    if (data.type === 'popup:decision') {
      try { ipcRenderer.send('popup:decision', { origin: data.origin, allow: !!data.allow, remember: !!data.remember }); } catch {}
    }
  } catch { /* noop */ }
});
