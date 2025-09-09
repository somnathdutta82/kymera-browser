import { app, ipcMain, session, dialog, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { clearCache as bdClearCache, getCacheSize as bdGetCacheSize, listCookies as bdListCookies, removeCookie as bdRemoveCookie, setCookie as bdSetCookie, exportAll as bdExportAll, importCookies as bdImportCookies } from './browsingData';

export enum IpcChannels {
  NewTab = 'tabs:new',
  CloseTab = 'tabs:close',
  Navigate = 'tabs:navigate',
  GetSearchEngine = 'settings:getSearchEngine',
  SetSearchEngine = 'settings:setSearchEngine',
  GetSettings = 'settings:get',
  SaveSettings = 'settings:save',
  ClearBrowsingData = 'settings:clearBrowsingData',
  ResetSettings = 'settings:reset',
  PickDownloadsDir = 'settings:pickDownloadsDir',
  OpenPath = 'system:openPath',
  // Browsing data backend
  BD_GetCacheSize = 'bd:getCacheSize',
  BD_ClearCache = 'bd:clearCache',
  BD_ListCookies = 'bd:listCookies',
  BD_SetCookie = 'bd:setCookie',
  BD_RemoveCookie = 'bd:removeCookie',
  BD_ExportAll = 'bd:exportAll',
  BD_ImportCookies = 'bd:importCookies',
  // Vault (password manager)
  Vault_Status = 'vault:status',
  Vault_Create = 'vault:create',
  Vault_Unlock = 'vault:unlock',
  Vault_Lock = 'vault:lock',
  Vault_List = 'vault:list',
  Vault_GetForOrigin = 'vault:getForOrigin',
  Vault_AddOrUpdate = 'vault:addOrUpdate',
  Vault_Remove = 'vault:remove',
  Vault_Persist = 'vault:persist',
  Vault_ChangeMaster = 'vault:changeMaster',
}

export type Settings = {
  searchEngine: string;
  homepage: string;
  theme: 'system' | 'light' | 'dark';
  language?: string; // 'system' | BCP47 like 'en-US'
  languageConfirmed?: boolean;
  doNotTrack: boolean;
  security?: {
    httpsOnly: boolean;
    allowInsecureLocalhost: boolean;
    allowCertBypass: boolean;
  blockPopups: boolean;
  };
  web3?: {
    walletConnectProjectId?: string;
    chains?: number[];
  preferredWallet?: string;
  };
  media?: {
    autoplay?: 'allow' | 'limit' | 'block';
    muteByDefault?: boolean;
    preferredMicId?: string;
    preferredCamId?: string;
    preferredSpeakerId?: string;
    rememberDecisions?: boolean;
  };
  startup?: {
    mode: 'home' | 'restore' | 'custom';
    urls?: string[];
  };
  zoom?: number; // 0.25 - 5.0
  lastSessionTabs?: string[];
  downloadsDir?: string;
  permissions?: {
    location: boolean;
    camera: boolean;
    microphone: boolean;
  notifications: boolean;
  bluetooth?: boolean;
  speakerSelection?: boolean;
  };
  // Per-origin notification permissions (granted/denied)
  notificationsOrigins?: Record<string, 'granted'|'denied'>;
  locationOrigins?: Record<string, 'granted'|'denied'>;
  popupOrigins?: Record<string, 'allow'|'block'>;
  // Bookmarks & UI
  bookmarks?: { id: string; title: string; url: string }[];
  showBookmarksBar?: boolean;
  // History
  historyEnabled?: boolean;
  history?: { id: string; title: string; url: string; ts: number }[];
  shortcuts?: ({ title: string; url: string; icon?: string } | null)[];
};

export const defaults: Settings = {
  searchEngine: 'https://duckduckgo.com/?q=%s',
  homepage: 'kymera://home',
  theme: 'light',
  language: 'system',
  languageConfirmed: false,
  doNotTrack: false,
  security: { httpsOnly: false, allowInsecureLocalhost: true, allowCertBypass: false, blockPopups: true },
  web3: { walletConnectProjectId: '', chains: [1], preferredWallet: '' },
  media: { autoplay: 'limit', muteByDefault: false, preferredMicId: '', preferredCamId: '', preferredSpeakerId: '', rememberDecisions: true },
  startup: { mode: 'home', urls: [] },
  zoom: 1,
  downloadsDir: app.getPath('downloads'),
  permissions: { location: false, camera: false, microphone: false, notifications: false, bluetooth: false, speakerSelection: false },
  notificationsOrigins: {},
  locationOrigins: {},
  popupOrigins: {},
  // Extend with new permissions defaults
  // Note: older settings.json may not have these keys; loadSettings merges them below
  // to ensure sensible defaults without overwriting existing choices.
  // bluetooth: false disables Web Bluetooth prompts, speakerSelection: false prevents setSinkId/selectAudioOutput.
  // These can be toggled in Settings > Bluetooth.
  // Kept here for clarity; actual defaults applied via merge below.
  // Bookmarks defaults
  bookmarks: [],
  showBookmarksBar: true,
  // History defaults
  historyEnabled: true,
  history: [],
  // Shortcuts (first run): 5 defaults + 7 empty placeholders
  shortcuts: [
    { title: 'Facebook', url: 'https://www.facebook.com' },
    { title: 'Instagram', url: 'https://www.instagram.com' },
    { title: 'Gmail', url: 'https://mail.google.com' },
    { title: 'YouTube', url: 'https://www.youtube.com' },
    { title: 'Amazon', url: 'https://www.amazon.com' },
    { title: 'Reddit', url: 'https://www.reddit.com' },
    null, null, null, null, null, null,
  ],
};

let settingsCache: Settings | null = null;

function settingsPath() {
  const dir = app.getPath('userData');
  return path.join(dir, 'settings.json');
}

function loadSettings(): Settings {
  try {
    const p = settingsPath();
    if (fs.existsSync(p)) {
      const raw = fs.readFileSync(p, 'utf8');
      const parsed = JSON.parse(raw);
      settingsCache = {
        ...defaults,
        ...parsed,
        security: { ...(defaults.security || {}), ...((parsed as any).security || {}) },
  web3: { ...defaults.web3, ...(parsed.web3 || {}) },
  media: { ...(defaults.media || {}), ...((parsed as any).media || {}) },
  permissions: { ...(defaults.permissions || {}), ...((parsed as any).permissions || {}) }
      };
  if (!(settingsCache as any).notificationsOrigins) (settingsCache as any).notificationsOrigins = {};
  if (!(settingsCache as any).locationOrigins) (settingsCache as any).locationOrigins = {};
  if (!(settingsCache as any).popupOrigins) (settingsCache as any).popupOrigins = {};
    } else settingsCache = { ...defaults };
  } catch {
    settingsCache = { ...defaults };
  }
  return settingsCache!;
}

export function saveSettings(next: Partial<Settings>): Settings {
  const current = settingsCache || loadSettings();
  const merged: Settings = {
    ...current,
    ...next,
  security: { ...(current.security||defaults.security!), ...(next.security||{}) },
    web3: { ...current.web3, ...(next.web3 || {}) },
  media: { ...current.media, ...(next.media || {}) },
  permissions: ({
      ...(defaults.permissions || {}),
      ...(current.permissions || {}),
      ...(next.permissions || {}),
    } as Settings['permissions']),
  notificationsOrigins: { ...(current as any).notificationsOrigins || {}, ...(next as any).notificationsOrigins || {} },
  locationOrigins: { ...(current as any).locationOrigins || {}, ...(next as any).locationOrigins || {} },
  popupOrigins: { ...(current as any).popupOrigins || {}, ...(next as any).popupOrigins || {} },
  };
  settingsCache = merged;
  try {
    fs.writeFileSync(settingsPath(), JSON.stringify(merged, null, 2), 'utf8');
  } catch { /* noop */ }
  return merged;
}

export function getActiveSettings(): Settings {
  return settingsCache || loadSettings();
}

export function registerIpcHandlers() {
  ipcMain.handle(IpcChannels.GetSearchEngine, () => getActiveSettings().searchEngine);
  ipcMain.handle(IpcChannels.SetSearchEngine, (_evt, url: string) => {
    if (url && url.includes('%s')) saveSettings({ searchEngine: url });
    return getActiveSettings().searchEngine;
  });

  ipcMain.handle(IpcChannels.GetSettings, () => getActiveSettings());
  ipcMain.handle(IpcChannels.SaveSettings, (_evt, partial: Partial<Settings>) => saveSettings(partial));
  ipcMain.handle(IpcChannels.ResetSettings, () => {
    settingsCache = { ...defaults };
    try { fs.writeFileSync(settingsPath(), JSON.stringify(settingsCache, null, 2), 'utf8'); } catch {}
    return settingsCache;
  });
  ipcMain.handle(IpcChannels.ClearBrowsingData, async (_evt, what: 'cache' | 'cookies' | 'storage' | 'all') => {
    const s = session.defaultSession;
    if (!s) return false;
    try {
      if (what === 'cache' || what === 'all') await s.clearCache();
      if (what === 'cookies' || what === 'all') await s.clearStorageData({ storages: ['cookies'] });
      if (what === 'storage' || what === 'all') await s.clearStorageData({});
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle(IpcChannels.PickDownloadsDir, async () => {
    const res = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (res.canceled || !res.filePaths.length) return null;
    const dir = res.filePaths[0];
    saveSettings({ downloadsDir: dir });
    return dir;
  });

  ipcMain.handle(IpcChannels.OpenPath, async (_evt, targetPath: string) => {
    if (!targetPath) return false;
    try {
      await shell.openPath(targetPath);
      return true;
    } catch {
      return false;
    }
  });

  // Clipboard handlers (text / html / image dataURL)
  try {
    const { clipboard, nativeImage } = require('electron') as typeof import('electron');
    ipcMain.handle('clipboard:readText', () => {
      try { return clipboard.readText(); } catch { return ''; }
    });
    ipcMain.handle('clipboard:writeText', (_e, text: string) => {
      try { clipboard.writeText(String(text ?? '')); return true; } catch { return false; }
    });
    ipcMain.handle('clipboard:readHTML', () => {
      try { return clipboard.readHTML(); } catch { return ''; }
    });
    ipcMain.handle('clipboard:writeHTML', (_e, html: string) => {
      try { clipboard.writeHTML(String(html ?? '')); return true; } catch { return false; }
    });
    ipcMain.handle('clipboard:readImage', () => {
      try { const img = clipboard.readImage(); return img.isEmpty() ? null : img.toDataURL(); } catch { return null; }
    });
    ipcMain.handle('clipboard:writeImage', (_e, dataUrl: string) => {
      try {
        if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return false;
        const img = nativeImage.createFromDataURL(dataUrl);
        if (!img || img.isEmpty()) return false;
        clipboard.writeImage(img);
        return true;
      } catch { return false; }
    });
  } catch { /* noop */ }

  // Browsing data backend handlers
  ipcMain.handle(IpcChannels.BD_GetCacheSize, async () => bdGetCacheSize());
  ipcMain.handle(IpcChannels.BD_ClearCache, async () => bdClearCache());
  ipcMain.handle(IpcChannels.BD_ListCookies, async (_evt, filter?: Electron.CookiesGetFilter) => bdListCookies(filter || {}));
  ipcMain.handle(IpcChannels.BD_SetCookie, async (_evt, cookie: any) => bdSetCookie(cookie));
  ipcMain.handle(IpcChannels.BD_RemoveCookie, async (_evt, url: string, name: string) => bdRemoveCookie(url, name));
  ipcMain.handle(IpcChannels.BD_ExportAll, async () => bdExportAll());
  ipcMain.handle(IpcChannels.BD_ImportCookies, async (_evt, filePath?: string) => bdImportCookies(filePath));

  // Vault handlers
  const v = require('./vault') as typeof import('./vault');
  ipcMain.handle(IpcChannels.Vault_Status, () => v.getStatus());
  ipcMain.handle(IpcChannels.Vault_Create, async (_e, master: string) => v.createVault(master));
  ipcMain.handle(IpcChannels.Vault_Unlock, async (_e, master: string) => v.unlockVault(master));
  ipcMain.handle(IpcChannels.Vault_Lock, () => v.lockVault());
  ipcMain.handle(IpcChannels.Vault_List, () => v.listEntries());
  ipcMain.handle(IpcChannels.Vault_GetForOrigin, (_e, origin: string) => v.getForOrigin(origin));
  ipcMain.handle(IpcChannels.Vault_AddOrUpdate, (_e, entry: any) => v.addOrUpdate(entry));
  ipcMain.handle(IpcChannels.Vault_Remove, (_e, id: string) => v.remove(id));
  ipcMain.handle(IpcChannels.Vault_Persist, (_e, master: string) => v.persist(master));
  ipcMain.handle(IpcChannels.Vault_ChangeMaster, (_e, oldPass: string, newPass: string) => v.changeMasterPassword(oldPass, newPass));
}
