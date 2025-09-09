import { app, BrowserWindow, shell, ipcMain, Menu, session, Notification as ElectronNotification, dialog } from 'electron';
import tls from 'tls';
import path from 'path';
import WindowStateKeeper from 'electron-window-state';
import { registerIpcHandlers, getActiveSettings, saveSettings } from './ipc';
import { initAutoUpdater, configureFeed } from './updates';
import { initDownloadManager } from './downloadManager';
import { logger } from './logger';
import type { PopupDecisionData, GeolocationResponseData } from './types';
import type { StoredNotification as SharedStoredNotification } from './types';

const isDev = !app.isPackaged;

let mainWindow: BrowserWindow | null = null;
// In-memory allowlist for insecure certificate bypass (per-host) during this app session
const allowedInsecureHosts = new Set<string>();
let updaterInitialized = false;
// Notification history (persisted)
type StoredNotification = { id: string; ts: number; title: string; body?: string; origin?: string; icon?: string };
let notificationHistory: StoredNotification[] = [];
function notificationsPath() { try { return path.join(app.getPath('userData'), 'notifications.json'); } catch { return 'notifications.json'; } }
function loadNotifications() {
  try { const p = notificationsPath(); if (require('fs').existsSync(p)) { notificationHistory = JSON.parse(require('fs').readFileSync(p,'utf8')); } } catch { notificationHistory = []; }
}
function saveNotifications() { try { require('fs').writeFileSync(notificationsPath(), JSON.stringify(notificationHistory.slice(0,500), null, 2)); } catch {} }
// In-memory rate limiting for notifications: max 5 per origin per 10s
const notificationRateWindowMs = 10_000;
const notificationRateMax = 5;
const notificationRecent: Record<string, number[]> = {};

// Geolocation pending callbacks keyed by origin (fixes earlier multi-listener bug)
const pendingGeoRequests: Record<string, { callback: (allow: boolean)=>void; timer: NodeJS.Timeout }> = {};

// Popup blocked attempt cache (session only)
type PopupAttempt = { url: string; ts: number };
const popupBlockedAttempts: Record<string, PopupAttempt[]> = {};
// Cached locale label map for menus (lightweight; full UI uses i18next in renderer)
function currentLang(): string {
  try {
    const s = getActiveSettings();
    const sel = s.language || 'system';
    return sel === 'system' ? (app.getLocale() || 'en') : sel;
  } catch { return 'en'; }
}

function L(key: string): string {
  const lang = currentLang().toLowerCase();
  const base = lang.split('-')[0];
  const dict: Record<string, Record<string,string>> = {
    en: {
      file: 'File', quit: 'Quit', view: 'View', viewSource: 'View Page Source', reload: 'Reload', devtools: 'Toggle Developer Tools',
  ctxToggleDevtools: 'Toggle Developer Tools', ctxViewSource: 'View Page Source', ctxSavePage: 'Save Page As…', ctxPrint: 'Print…',
      appTitle: 'Kymera Browser'
    },
  es: { file: 'Archivo', quit: 'Salir', view: 'Ver', viewSource: 'Ver código fuente', reload: 'Recargar', devtools: 'Alternar herramientas para desarrolladores', ctxToggleDevtools: 'Alternar herramientas para desarrolladores', ctxViewSource: 'Ver código fuente', ctxSavePage: 'Guardar página como…', ctxPrint: 'Imprimir…', appTitle: 'Navegador Kymera' },
  fr: { file: 'Fichier', quit: 'Quitter', view: 'Affichage', viewSource: 'Afficher le code source', reload: 'Recharger', devtools: 'Basculer les outils de développement', ctxToggleDevtools: 'Basculer les outils de développement', ctxViewSource: 'Afficher le code source', ctxSavePage: 'Enregistrer la page sous…', ctxPrint: 'Imprimer…', appTitle: 'Navigateur Kymera' },
  de: { file: 'Datei', quit: 'Beenden', view: 'Ansicht', viewSource: 'Seitenquelltext anzeigen', reload: 'Neu laden', devtools: 'Entwicklertools umschalten', ctxToggleDevtools: 'Entwicklertools umschalten', ctxViewSource: 'Seitenquelltext anzeigen', ctxSavePage: 'Seite speichern unter…', ctxPrint: 'Drucken…', appTitle: 'Kymera Browser' },
  pt: { file: 'Arquivo', quit: 'Sair', view: 'Exibir', viewSource: 'Ver código-fonte da página', reload: 'Recarregar', devtools: 'Alternar ferramentas de desenvolvedor', ctxToggleDevtools: 'Alternar ferramentas de desenvolvedor', ctxViewSource: 'Ver código-fonte da página', ctxSavePage: 'Salvar página como…', ctxPrint: 'Imprimir…', appTitle: 'Navegador Kymera' },
  it: { file: 'File', quit: 'Esci', view: 'Vista', viewSource: 'Visualizza sorgente pagina', reload: 'Ricarica', devtools: 'Attiva/disattiva strumenti sviluppatore', ctxToggleDevtools: 'Attiva/disattiva strumenti sviluppatore', ctxViewSource: 'Visualizza sorgente pagina', ctxSavePage: 'Salva pagina con nome…', ctxPrint: 'Stampa…', appTitle: 'Browser Kymera' },
  nl: { file: 'Bestand', quit: 'Afsluiten', view: 'Beeld', viewSource: 'Paginabron weergeven', reload: 'Herladen', devtools: 'Ontwikkelhulpmiddelen wisselen', ctxToggleDevtools: 'Ontwikkelhulpmiddelen wisselen', ctxViewSource: 'Paginabron weergeven', ctxSavePage: 'Pagina opslaan als…', ctxPrint: 'Afdrukken…', appTitle: 'Kymera-browser' },
  pl: { file: 'Plik', quit: 'Zakończ', view: 'Widok', viewSource: 'Zobacz źródło strony', reload: 'Odśwież', devtools: 'Przełącz narzędzia deweloperskie', ctxToggleDevtools: 'Przełącz narzędzia deweloperskie', ctxViewSource: 'Zobacz źródło strony', ctxSavePage: 'Zapisz stronę jako…', ctxPrint: 'Drukuj…', appTitle: 'Przeglądarka Kymera' },
  ru: { file: 'Файл', quit: 'Выход', view: 'Вид', viewSource: 'Просмотр кода страницы', reload: 'Перезагрузить', devtools: 'Инструменты разработчика', ctxToggleDevtools: 'Инструменты разработчика', ctxViewSource: 'Просмотр кода страницы', ctxSavePage: 'Сохранить страницу как…', ctxPrint: 'Печать…', appTitle: 'Браузер Kymera' },
  ja: { file: 'ファイル', quit: '終了', view: '表示', viewSource: 'ページのソースを表示', reload: '再読み込み', devtools: 'デベロッパーツールの切り替え', ctxToggleDevtools: 'デベロッパーツールの切り替え', ctxViewSource: 'ページのソースを表示', ctxSavePage: 'ページを名前を付けて保存…', ctxPrint: '印刷…', appTitle: 'Kymera ブラウザ' },
  ko: { file: '파일', quit: '종료', view: '보기', viewSource: '페이지 소스 보기', reload: '새로고침', devtools: '개발자 도구 전환', ctxToggleDevtools: '개발자 도구 전환', ctxViewSource: '페이지 소스 보기', ctxSavePage: '페이지 다른 이름으로 저장…', ctxPrint: '인쇄…', appTitle: 'Kymera 브라우저' },
  th: { file: 'ไฟล์', quit: 'ออก', view: 'มุมมอง', viewSource: 'ดูซอร์สของหน้า', reload: 'โหลดใหม่', devtools: 'สลับเครื่องมือสำหรับนักพัฒนา', ctxToggleDevtools: 'สลับเครื่องมือสำหรับนักพัฒนา', ctxViewSource: 'ดูซอร์สของหน้า', ctxSavePage: 'บันทึกหน้าเป็น…', ctxPrint: 'พิมพ์…', appTitle: 'เบราว์เซอร์ Kymera' },
  vi: { file: 'Tệp', quit: 'Thoát', view: 'Xem', viewSource: 'Xem mã nguồn trang', reload: 'Tải lại', devtools: 'Bật/tắt công cụ dành cho nhà phát triển', ctxToggleDevtools: 'Bật/tắt công cụ dành cho nhà phát triển', ctxViewSource: 'Xem mã nguồn trang', ctxSavePage: 'Lưu trang thành…', ctxPrint: 'In…', appTitle: 'Trình duyệt Kymera' },
  id: { file: 'Berkas', quit: 'Keluar', view: 'Tampilan', viewSource: 'Lihat Sumber Halaman', reload: 'Muat ulang', devtools: 'Beralih Alat Pengembang', ctxToggleDevtools: 'Beralih Alat Pengembang', ctxViewSource: 'Lihat Sumber Halaman', ctxSavePage: 'Simpan halaman sebagai…', ctxPrint: 'Cetak…', appTitle: 'Peramban Kymera' },
  ro: { file: 'Fișier', quit: 'Ieșire', view: 'Vizualizare', viewSource: 'Vezi sursa paginii', reload: 'Reîncarcă', devtools: 'Comută instrumentele pentru dezvoltatori', ctxToggleDevtools: 'Comută instrumentele pentru dezvoltatori', ctxViewSource: 'Vezi sursa paginii', ctxSavePage: 'Salvează pagina ca…', ctxPrint: 'Printează…', appTitle: 'Browserul Kymera' },
  tr: { file: 'Dosya', quit: 'Çıkış', view: 'Görünüm', viewSource: 'Sayfa Kaynağını Görüntüle', reload: 'Yeniden Yükle', devtools: 'Geliştirici Araçlarını Aç/Kapat', ctxToggleDevtools: 'Geliştirici Araçlarını Aç/Kapat', ctxViewSource: 'Sayfa Kaynağını Görüntüle', ctxSavePage: 'Sayfayı Farklı Kaydet…', ctxPrint: 'Yazdır…', appTitle: 'Kymera Tarayıcı' },
  hi: { file: 'फ़ाइल', quit: 'बंद करें', view: 'दृश्य', viewSource: 'पेज स्रोत देखें', reload: 'रिलोड', devtools: 'डेवलपर टूल्स टॉगल करें', ctxToggleDevtools: 'डेवलपर टूल्स टॉगल करें', ctxViewSource: 'पेज स्रोत देखें', ctxSavePage: 'पेज ऐसे सहेजें…', ctxPrint: 'प्रिंट…', appTitle: 'Kymera ब्राउज़र' },
  bn: { file: 'ফাইল', quit: 'বের হন', view: 'ভিউ', viewSource: 'পেজ সোর্স দেখুন', reload: 'রিলোড', devtools: 'ডেভেলপার টুলস টগল', ctxToggleDevtools: 'ডেভেলপার টুলস টগল', ctxViewSource: 'পেজ সোর্স দেখুন', ctxSavePage: 'পৃষ্ঠা সংরক্ষণ করুন…', ctxPrint: 'প্রিন্ট…', appTitle: 'Kymera ব্রাউজার' },
  'zh-cn': { file: '文件', quit: '退出', view: '查看', viewSource: '查看页面源代码', reload: '重新加载', devtools: '切换开发者工具', ctxToggleDevtools: '切换开发者工具', ctxViewSource: '查看页面源代码', ctxSavePage: '页面另存为…', ctxPrint: '打印…', appTitle: 'Kymera 浏览器' },
  'zh-tw': { file: '檔案', quit: '結束', view: '檢視', viewSource: '檢視網頁原始碼', reload: '重新載入', devtools: '切換開發者工具', ctxToggleDevtools: '切換開發者工具', ctxViewSource: '檢視網頁原始碼', ctxSavePage: '網頁另存新檔…', ctxPrint: '列印…', appTitle: 'Kymera 瀏覽器' },
  };
  const d = dict[lang] || dict[base] || dict.en;
  return d[key] || dict.en[key] || key;
}

// Sanitize filename for filesystem (basic cross-platform safe subset)
function safeFilename(name: string): string {
  try {
    const cleaned = name.replace(/[/\\?%*:|"<>]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!cleaned) return 'page';
    return cleaned.slice(0, 80);
  } catch { return 'page'; }
}

function trimAndLimitNotification(rec: StoredNotification): StoredNotification {
  // Truncate overly long title/body to avoid UI / system issues
  const maxTitle = 120;
  const maxBody = 500;
  if (rec.title.length > maxTitle) rec.title = rec.title.slice(0, maxTitle - 1) + '…';
  if (rec.body && rec.body.length > maxBody) rec.body = rec.body.slice(0, maxBody - 1) + '…';
  return rec;
}

function allowNotificationForOrigin(origin?: string): boolean {
  if (!origin) return true; // fallback; permission gating handled elsewhere
  const now = Date.now();
  const arr = notificationRecent[origin] || (notificationRecent[origin] = []);
  // Evict timestamps outside window
  while (arr.length && now - arr[0] > notificationRateWindowMs) arr.shift();
  if (arr.length >= notificationRateMax) return false;
  arr.push(now);
  return true;
}

function recordPopupBlocked(origin: string, url: string) {
  const list = popupBlockedAttempts[origin] || (popupBlockedAttempts[origin] = []);
  list.push({ url, ts: Date.now() });
  if (list.length > 20) list.splice(0, list.length - 20);
}

function getPopupDecision(origin: string): 'allow'|'block'|undefined {
  try { return (getActiveSettings() as any).popupOrigins?.[origin]; } catch { return undefined; }
}

function buildAppMenu(): Electron.Menu {
  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: L('file'),
      submenu: [
        { role: 'quit', label: L('quit') }
      ]
    },
    {
      label: L('view'),
      submenu: [
        {
          label: L('viewSource'),
          accelerator: process.platform === 'darwin' ? 'Cmd+U' : 'Ctrl+U',
          click: () => {
            const win = BrowserWindow.getFocusedWindow() || mainWindow;
            win?.webContents.send('request-open-view-source');
          }
        },
        { type: 'separator' },
        { role: 'reload', label: L('reload') },
        { role: 'toggleDevTools', label: L('devtools') }
      ]
    }
  ];
  return Menu.buildFromTemplate(template);
}

function getPreloadPath() {
  const p = path.join(__dirname, '../preload/index.js');
  return p;
}

export function getWebviewPreloadPath() {
  return path.join(__dirname, '../preload/webview.js');
}

async function createWindow() {
  const mainWindowState = WindowStateKeeper({
    defaultWidth: 1280,
    defaultHeight: 800,
  });

  mainWindow = new BrowserWindow({
    x: mainWindowState.x,
    y: mainWindowState.y,
    width: mainWindowState.width,
    height: mainWindowState.height,
  title: L('appTitle'),
  icon: path.join(__dirname, '../../assets/icon.ico'), // App icon for taskbar/dock
  webPreferences: {
      preload: getPreloadPath(),
      nodeIntegration: false,
      contextIsolation: true,
  sandbox: false,
      webviewTag: true,
      spellcheck: false,
    },
  frame: false,
  titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : undefined,
    show: false,
  });

  mainWindowState.manage(mainWindow);

  mainWindow.on('ready-to-show', () => mainWindow?.show());
  mainWindow.on('closed', () => (mainWindow = null));
  try { mainWindow.setTitle(L('appTitle')); } catch {}

  // Security: open external links in default OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Never allow the top-level UI to navigate away
  mainWindow.webContents.on('will-navigate', (event, url) => {
    event.preventDefault();
  });

  const indexHtml = path.join(__dirname, '../renderer/index.html');
  await mainWindow.loadFile(indexHtml);

  // DevTools can be toggled manually via menu if needed

  // Notify renderer about maximize state changes
  mainWindow.on('maximize', () => mainWindow?.webContents.send('win:isMaximized', true));
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('win:isMaximized', false));

  // Initialize auto-updater (only once)
  if (!updaterInitialized) {
    try {
      initAutoUpdater(mainWindow, { auto: true, intervalMinutes: 240 });
      // Optional: allow overriding feed via env var KYMERA_UPDATES_URL (generic provider)
      if (process.env.KYMERA_UPDATES_URL) configureFeed(process.env.KYMERA_UPDATES_URL);
      updaterInitialized = true;
    } catch { /* noop */ }
  }

  // Initialize download manager
  try {
    initDownloadManager(mainWindow);
  } catch { /* noop */ }
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Persist popup allow/block decisions from renderer
ipcMain.on('popup:decision', (_e, payload: PopupDecisionData) => {
  try {
    if (!payload?.origin) return;
    if (payload.remember) {
      const s = getActiveSettings();
      const map = { ...(s as any).popupOrigins || {}, [payload.origin]: payload.allow ? 'allow' : 'block' };
      saveSettings({ popupOrigins: map });
    }
    // If immediate allow requested (not already auto-retried by site), sending a hint to renderer could re-open last blocked URL if we stored it (future enhancement)
  } catch { /* noop */ }
});

// Geolocation decision from renderer (fix: map to correct origin callback)
ipcMain.on('geo:response', (_e, payload: GeolocationResponseData) => {
  try {
    const origin = payload?.origin || '';
    const pending = pendingGeoRequests[origin];
    if (pending) {
      delete pendingGeoRequests[origin];
      pending.callback(!!payload.allow);
    }
  } catch { /* noop */ }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) void createWindow();
});

app.whenReady().then(() => {
  registerIpcHandlers();
  loadNotifications();
  // Set a minimal application menu with a View Source accelerator (Ctrl/Cmd+U)
  try { Menu.setApplicationMenu(buildAppMenu()); } catch { /* noop */ }
  // Window control handlers
  ipcMain.handle('win:minimize', () => {
    const w = BrowserWindow.getFocusedWindow();
    if (w) w.minimize();
    return true;
  });
  ipcMain.handle('win:maximizeOrRestore', () => {
    const w = BrowserWindow.getFocusedWindow();
    if (!w) return false;
    if (w.isMaximized()) w.unmaximize(); else w.maximize();
    return w.isMaximized();
  });
  ipcMain.handle('win:isMaximized', () => {
    const w = BrowserWindow.getFocusedWindow();
    return !!w?.isMaximized();
  });
  ipcMain.handle('win:close', () => {
    const w = BrowserWindow.getFocusedWindow();
    if (w) w.close();
    return true;
  });
  // Lightweight system notification bridge (used for site notifications when allowed)
  ipcMain.handle('system:notify', (_evt, payload: any) => {
    try {
      const p = payload || {};
      // Basic allowlist of fields
      const title = String(p.title || '');
      if (!title) return false;
  // Rate limiting by origin
  const origin = typeof p.origin === 'string' ? p.origin : (typeof p.options?.origin === 'string' ? p.options.origin : undefined);
  if (!allowNotificationForOrigin(origin)) {
    logger.warn('notifications', 'Rate limit exceeded for origin', { origin });
    return false;
  }
      const opts: Electron.NotificationConstructorOptions = {
        title,
        body: String(p.options?.body || ''),
        silent: !!p.options?.silent,
      };
      if (p.options?.icon && typeof p.options.icon === 'string') {
        // Basic icon URL safety check: only allow http(s) and file protocols
        try {
          const iconUrl = new URL(p.options.icon);
          if (['http:', 'https:', 'file:'].includes(iconUrl.protocol)) {
            opts.icon = p.options.icon;
          }
        } catch { /* invalid URL; skip icon */ }
      }
  const n = new ElectronNotification(opts);
    // Click: forward to renderer (first window)
    try { n.on('click', () => { try { mainWindow?.webContents.send('notifications:clicked', { id: p.id, title, body: opts.body, origin: p.origin }); } catch {} }); } catch {}
      n.show();
  const rec: StoredNotification = trimAndLimitNotification({ id: p.id || `ntf_${Date.now()}_${Math.random().toString(36).slice(2)}`, ts: Date.now(), title, body: opts.body, origin: p.origin, icon: (opts.icon as any)||undefined });
    notificationHistory.unshift(rec);
    notificationHistory = notificationHistory.slice(0,500);
    saveNotifications();
      return true;
    } catch {
      return false;
    }
  });
  ipcMain.handle('system:notifications:getHistory', () => notificationHistory);
  // Provide webview preload path to renderer when asked
  ipcMain.handle('get:webviewPreloadPath', () => getWebviewPreloadPath());
  // Rebuild menus on language change from renderer
  ipcMain.on('i18n:changed', () => {
    try { Menu.setApplicationMenu(buildAppMenu()); } catch {}
    try { mainWindow?.setTitle(L('appTitle')); } catch {}
  });

  // Apply Chromium autoplay policy based on settings before any renderer is created
  try {
    const media = (getActiveSettings().media || {}) as any;
    const policy = String(media.autoplay || 'limit');
    if (policy === 'allow') {
      app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
    } else if (policy === 'block') {
      // Stricter than default: always require explicit user activation
      app.commandLine.appendSwitch('autoplay-policy', 'document-user-activation-required');
    }
  } catch { /* noop */ }

  // Set a modern, Chrome-aligned User-Agent for better HTML5 compatibility
  try {
    const s = session.defaultSession;
    if (s) {
      const chrome = process.versions.chrome || '124.0.0.0'; // Keep this reasonably up-to-date
      const platformUA = process.platform === 'win32'
        ? 'Windows NT 10.0; Win64; x64'
        : (process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'X11; Linux x86_64');
      // Use a clean Chrome-like UA without extra product tokens for maximum site compatibility
      const ua = `Mozilla/5.0 (${platformUA}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chrome} Safari/537.36`;
      s.setUserAgent(ua);
    }
  } catch { /* noop */ }

  // Now it's safe to create the first window
  void createWindow();
  // Apply Do Not Track header based on settings
  const s = session.defaultSession;
  if (s) {
    // Resolve Accept-Language preferences from settings or system
    const getAcceptLanguage = () => {
      try {
        const st = getActiveSettings();
        const sel = (st.language || 'system');
        const loc = sel === 'system' ? (app.getLocale() || 'en-US') : sel;
        const primary = loc.includes('-') ? loc : `${loc}-${loc.toUpperCase()}`;
        return `${primary},${loc.split('-')[0]};q=0.9`;
      } catch { return 'en-US,en;q=0.9'; }
    };
    // Enforce HTTPS-only if enabled in settings; block http navigations in webviews
    const getHttpsOnly = () => {
      try { return !!getActiveSettings().security?.httpsOnly; } catch { return false; }
    };
    s.webRequest.onBeforeSendHeaders((details, callback) => {
      try {
        const headers = details.requestHeaders || {} as Record<string, string>;
        if (getActiveSettings().doNotTrack) headers['DNT'] = '1';
        headers['Accept-Language'] = getAcceptLanguage();

        // Spoof Client Hints for all domains to appear like a standard Chrome browser.
        // This is critical for services like Google login.
        const chromeFull = process.versions.chrome || '124.0.0.0';
        const chromeMajor = chromeFull.split('.')[0] || '124';
        const platformName = process.platform === 'win32' ? 'Windows' : (process.platform === 'darwin' ? 'macOS' : 'Linux');
        
        headers['Sec-CH-UA'] = `"Google Chrome";v="${chromeMajor}", "Chromium";v="${chromeMajor}", "Not.A/Brand";v="99"`;
        headers['Sec-CH-UA-Mobile'] = '?0';
        headers['Sec-CH-UA-Platform'] = `"${platformName}"`;

        callback({ cancel: false, requestHeaders: headers });
      } catch {
        // Safe fallback on any error
        callback({ cancel: false });
      }
    });
    s.webRequest.onBeforeRequest((details, callback) => {
      const url = details.url || '';
      if (getHttpsOnly()) {
        try {
          const u = new URL(url);
          if (u.protocol === 'http:') return callback({ cancel: true });
        } catch { return callback({ cancel: true }); }
      }
      callback({ cancel: false });
    });
    // Proactively answer permission checks according to settings
    try {
      s.setPermissionCheckHandler((_wc, permission, _origin, details: any) => {
        const settings = getActiveSettings();
        const perms = (settings.permissions || {}) as any;
        if (permission === 'geolocation') {
          // Force the asynchronous permission request handler unless we already have a per-origin decision.
          try {
            const locMap = (settings as any).locationOrigins || {};
            const origin = details?.securityOrigin || '';
            if (origin && locMap[origin] === 'granted') return true; // fast allow
            if (origin && locMap[origin] === 'denied') return false; // fast deny
          } catch { /* noop */ }
          // No stored decision: return false here to ensure Chromium triggers the permission request flow.
          // The request handler will show our custom prompt (and may allow/deny based on global toggle).
          return false;
        }
        if (permission === 'notifications') return !!perms.notifications;
        if (permission === 'media') {
          const wantsAudio = details?.mediaTypes?.includes?.('audio');
          const wantsVideo = details?.mediaTypes?.includes?.('video');
          return (wantsAudio ? !!perms.microphone : true) && (wantsVideo ? !!perms.camera : true);
        }
        return false;
      });
    } catch { /* noop */ }
    // Permission requests
    s.setPermissionRequestHandler((wc, permission, callback, details: any) => {
      const settings = getActiveSettings();
      const perms = settings.permissions || {} as any;
      if (permission === 'geolocation') {
        const origin = details?.securityOrigin || '';
        try {
          const locMap = (settings as any).locationOrigins || {};
          if (origin && locMap[origin] === 'granted') return callback(true);
          if (origin && locMap[origin] === 'denied') return callback(false);
        } catch { /* noop */ }
        // Previous behavior: if global perms.location was false we auto-denied.
        // New behavior: always prompt so user can make a per-origin decision even if global toggle is off.
        try {
          if (pendingGeoRequests[origin]) {
            try { clearTimeout(pendingGeoRequests[origin].timer); } catch {}
          }
          const timer = setTimeout(() => {
            try { delete pendingGeoRequests[origin]; } catch {}
            try { callback(false); } catch {}
          }, 30_000);
          pendingGeoRequests[origin] = { callback: (allow: boolean) => {
            try { clearTimeout(timer); } catch {}
            try { callback(allow); } catch {}
          }, timer };
          mainWindow?.webContents.send('geo:prompt', { origin });
        } catch (err) {
          logger.error('geolocation', 'Failed to send geo prompt', { origin, error: err });
          callback(false);
        }
        return;
      }
      if (permission === 'notifications') return callback(!!perms.notifications);
      if (permission === 'media') {
        // If details has mediaTypes we can be granular; else combine
        const wantsAudio = details?.mediaTypes?.includes?.('audio');
        const wantsVideo = details?.mediaTypes?.includes?.('video');
        const allow = (wantsAudio ? !!perms.microphone : true) && (wantsVideo ? !!perms.camera : true);
        return callback(allow);
      }
      if (permission === 'speaker-selection') {
        return callback(!!perms.speakerSelection);
      }
      // Default deny
      callback(false);
    });

    // Handle Bluetooth pairing flows (Windows/Linux; macOS handled by OS)
    try {
      s.setBluetoothPairingHandler((details, callback) => {
        // Forward to renderer for UX and store a one-shot callback
        try { mainWindow?.webContents.send('bluetooth:pairing-request', details); } catch { /* noop */ }
        const once = (_event: any, response: any) => {
          try { callback(response); } catch { /* noop */ }
          try { ipcMain.removeListener('bluetooth:pairing-response', once); } catch { /* noop */ }
        };
        ipcMain.on('bluetooth:pairing-response', once);
      });
    } catch { /* noop */ }
  }
  // Handle certificate errors and allow controlled bypasses
  app.on('certificate-error', (event, webContents, url, error, certificate, callback) => {
    event.preventDefault();
    try {
      const u = new URL(url);
      const host = u.hostname;
      const security = getActiveSettings().security || { httpsOnly: false, allowInsecureLocalhost: true, allowCertBypass: false };
      // Allow localhost dev if enabled
      if (security.allowInsecureLocalhost && (host === 'localhost' || host === '127.0.0.1' || host === '::1')) {
        return callback(true);
      }
      // Allow if user explicitly allowed this host and setting permits bypass
      if (security.allowCertBypass && allowedInsecureHosts.has(host)) {
        return callback(true);
      }
      // Otherwise, block
      return callback(false);
    } catch {
      return callback(false);
    }
  });
  // IPC to allow insecure cert for a given URL (adds host to in-memory allowlist)
  ipcMain.handle('security:allowInsecureForUrl', (_evt, targetUrl: string) => {
    try {
      const u = new URL(String(targetUrl || ''));
      const security = getActiveSettings().security || { allowCertBypass: false } as any;
      if (!security.allowCertBypass) return false;
      allowedInsecureHosts.add(u.hostname);
      return true;
    } catch {
      return false;
    }
  });
  
  // IPC to get current allowed insecure hosts (for settings UI)
  ipcMain.handle('security:getAllowedInsecureHosts', () => {
    return Array.from(allowedInsecureHosts);
  });
  
  // IPC to clear allowed insecure hosts
  ipcMain.handle('security:clearAllowedInsecureHosts', () => {
    allowedInsecureHosts.clear();
    return true;
  });
  
  // Logger IPC handlers
  ipcMain.handle('logger:getRecentLogs', (_evt, count?: number) => {
    return logger.getRecentLogs(count);
  });
  
  ipcMain.handle('logger:setLevel', (_evt, level: string) => {
    if (['debug', 'info', 'warn', 'error'].includes(level)) {
      logger.setLevel(level as any);
      return true;
    }
    return false;
  });
  
  ipcMain.handle('logger:clearLogs', () => {
    logger.clearLogs();
    return true;
  });
  // Handle DevTools toggle for webviews from renderer
  ipcMain.handle('devtools:toggleWebview', async (_evt, webContentsId: number) => {
    try {
      const webContents = require('electron').webContents.fromId(webContentsId);
      if (!webContents) return false;
      if (webContents.isDevToolsOpened()) {
        webContents.closeDevTools();
      } else {
        webContents.openDevTools({ mode: 'right' });
      }
      return true;
    } catch {
      return false;
    }
  });
  // Print to PDF data URL helper (for custom preview when native preview unavailable)
  ipcMain.handle('print:toPdfDataUrl', async (_evt, targetUrl: string) => {
    try {
      const url = String(targetUrl || '').trim();
      if (!url) return null;
      // Reuse existing invisible offscreen window to avoid flicker
      const temp = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
      await temp.loadURL(url);
      const data = await temp.webContents.printToPDF({ printBackground: true });
      try { temp.destroy(); } catch {}
      const b64 = data.toString('base64');
      return `data:application/pdf;base64,${b64}`;
    } catch (err) {
      try { logger.error('print', 'Failed to generate PDF preview', { error: (err as any)?.message }); } catch {}
      return null;
    }
  });
  // IPC to clear a given session partition (cookies, cache, storage)
  ipcMain.handle('session:clearPartition', async (_evt, partition: string) => {
    try {
      if (!partition) return false;
      const ses = session.fromPartition(partition, { cache: false });
      await ses.clearCache();
      await ses.clearStorageData({});
      return true;
    } catch {
      return false;
    }
  });

// IPC to fetch SSL/TLS info for a given HTTPS URL
  const activeTlsRequests = new Set<string>();
  ipcMain.handle('security:getSslInfo', async (_evt, targetUrl: string) => {
    try {
      const u = new URL(String(targetUrl || ''));
      if (u.protocol !== 'https:') return null;
      const host = u.hostname;
      const port = Number(u.port) || 443;
      const requestKey = `${host}:${port}`;
      
      // Prevent concurrent requests to same host:port
      if (activeTlsRequests.has(requestKey)) return { error: 'concurrent_request' };
      activeTlsRequests.add(requestKey);
      
      const timeoutMs = 8000;
      const info = await new Promise<any>((resolve, reject) => {
        const sock = tls.connect({ host, port, servername: host, rejectUnauthorized: false }, function onConnect(this: tls.TLSSocket) {
          try {
            const cipher = this.getCipher();
            const protocol = (this as any).getProtocol?.() || '';
            const peer = this.getPeerCertificate(true) as any;
            const chain: any[] = [];
            let cur: any = peer;
            const seen = new Set();
            while (cur && !seen.has(cur.fingerprint)) {
              seen.add(cur.fingerprint);
              chain.push({
                subject: cur.subject,
                issuer: cur.issuer,
                subjectaltname: cur.subjectaltname,
                valid_from: cur.valid_from,
                valid_to: cur.valid_to,
                serialNumber: cur.serialNumber,
                fingerprint: cur.fingerprint,
              });
              cur = cur.issuerCertificate;
              if (cur && cur.fingerprint === chain[chain.length-1].fingerprint) break;
            }
            resolve({ host, port, protocol, cipher, certificate: chain[0] || null, chain });
          } catch (e) {
            reject(e);
          } finally {
            try { this.destroy(); } catch {}
          }
        });
        sock.setTimeout(timeoutMs, () => { try { sock.destroy(); } catch {}; reject(new Error('TLS timeout')); });
        sock.on('error', (err) => { try { sock.destroy(); } catch {}; reject(err); });
      });
      activeTlsRequests.delete(requestKey);
      return info;
    } catch (err: any) {
      const u = new URL(String(targetUrl || ''));
      const requestKey = `${u.hostname}:${Number(u.port) || 443}`;
      activeTlsRequests.delete(requestKey);
      return { error: err?.message || 'unknown_error' };
    }
  });
  // Apply downloads directory if customized
  try {
    const settings = getActiveSettings();
    if (settings.downloadsDir) app.setPath('downloads', settings.downloadsDir);
  } catch { /* noop */ }
  // (Removed noisy dev self-test that auto-opened DevTools and triggered Autofill.enable console errors.)
  // If needed later, gate behind explicit env var KYMERA_SELFTEST rather than always-on in dev.
  if (isDev && process.env.KYMERA_SELFTEST === '1') {
    setTimeout(() => {
      try {
        const testWin = new BrowserWindow({ show: false, webPreferences: { sandbox: false, contextIsolation: true, nodeIntegration: false } });
        testWin.loadURL('https://example.com')
          .then(() => testWin.webContents.loadURL('view-source:https://example.com'))
          .finally(() => setTimeout(() => { if (!testWin.isDestroyed()) testWin.destroy(); }, 800));
      } catch { /* noop */ }
    }, 800);
  }
});

// Harden webview creation
app.on('web-contents-created', (_e, contents) => {
  // Enable Web Bluetooth device selection across all WebContents
  try {
    (contents as any).on?.('select-bluetooth-device', (event: Electron.Event, deviceList: Array<{ deviceId: string; deviceName: string }>, callback: (deviceId?: string) => void) => {
      event.preventDefault();
      // Respect Settings permission; if disabled, cancel immediately
      let allow = true;
      try { allow = !!(getActiveSettings().permissions as any)?.bluetooth; } catch { allow = false; }
      if (!allow) {
        try { callback(''); } catch { /* noop */ }
        return;
      }
      // Forward device list to renderer and wait for selection
      try { (BrowserWindow.fromWebContents(contents) || mainWindow)?.webContents.send('bluetooth:select-request', { devices: deviceList }); } catch { /* noop */ }
      const selectOnce = (_evt: any, payload: { deviceId?: string }) => {
        try { callback(payload?.deviceId || ''); } catch { /* noop */ }
        try {
          ipcMain.removeListener('bluetooth:select', selectOnce);
          ipcMain.removeListener('bluetooth:cancel', cancelOnce);
        } catch { /* noop */ }
      };
      const cancelOnce = () => {
        try { callback(''); } catch { /* noop */ }
        try {
          ipcMain.removeListener('bluetooth:select', selectOnce);
          ipcMain.removeListener('bluetooth:cancel', cancelOnce);
        } catch { /* noop */ }
      };
      ipcMain.on('bluetooth:select', selectOnce);
      ipcMain.on('bluetooth:cancel', cancelOnce);
      
      // Cleanup listeners if webContents is destroyed
      const destroyCleanup = () => {
        try {
          ipcMain.removeListener('bluetooth:select', selectOnce);
          ipcMain.removeListener('bluetooth:cancel', cancelOnce);
        } catch { /* noop */ }
      };
      contents.once('destroyed', destroyCleanup);
    });
  } catch { /* noop */ }

  // Global context menu for all web contents (renderer and webviews)
  contents.on('context-menu', (event, params) => {
    const owner = BrowserWindow.fromWebContents(contents) || undefined;
    const type = (contents as any).getType?.() || '';
    const template: Electron.MenuItemConstructorOptions[] = [];

  if (type === 'webview') {
      template.push({
        label: L('ctxSavePage'),
        click: async () => {
          try {
            const pageUrl = contents.getURL?.() || '';
            if (!pageUrl) return;
            let title = '';
            try { title = await contents.executeJavaScript('document.title').catch(()=> '') || ''; } catch { title = ''; }
            if (!title) {
              try { title = new URL(pageUrl).hostname; } catch { title = 'page'; }
            }
            const defaultPath = path.join(app.getPath('downloads'), safeFilename(title) + '.html');
            const { canceled, filePath } = await dialog.showSaveDialog({
              title: L('ctxSavePage'),
              defaultPath,
              filters: [ { name: 'Web Page, Complete', extensions: ['html'] } ]
            });
            if (canceled || !filePath) return;
            await (contents as any).savePage(filePath, 'HTMLComplete');
            try { mainWindow?.webContents.send('save:page:result', { success: true, filePath }); } catch { /* noop */ }
          } catch (err: any) {
            try { mainWindow?.webContents.send('save:page:result', { success: false, error: err?.message || String(err) }); } catch { /* noop */ }
          }
        }
      });
      template.push({
        label: L('ctxPrint'),
        accelerator: process.platform === 'darwin' ? 'Cmd+P' : 'Ctrl+P',
        click: () => {
          try {
            const pageUrl = contents.getURL?.() || '';
            mainWindow?.webContents.send('print:preview', { url: pageUrl });
          } catch { /* noop */ }
        }
      });
    }

    template.push({
      label: L('ctxViewSource'),
      click: async () => {
        try {
          const ownerWin = BrowserWindow.fromWebContents(contents) || mainWindow;
          let url = '';
            try { url = contents.getURL?.() || ''; } catch {}
          if (type === 'webview' && url) ownerWin?.webContents.send('request-open-view-source', url);
          else ownerWin?.webContents.send('request-open-view-source');
        } catch { /* noop */ }
      }
    });

    template.push({
      label: L('ctxToggleDevtools'),
      click: () => {
        try {
          if (contents.isDestroyed?.()) return;
          // If already open, just close and exit early
          if (contents.isDevToolsOpened?.()) {
            try { contents.closeDevTools(); logger.debug('devtools', 'Closed DevTools for contents', { id: contents.id }); } catch { /* noop */ }
            return;
          }
          // Attempt 1: direct open (dock right for main window; undocked for webview for reliability)
          let opened = false;
          try {
            const mode = (type === 'webview') ? 'undocked' : 'right';
            contents.openDevTools({ mode: mode as any });
            opened = !!contents.isDevToolsOpened?.();
            logger.debug('devtools', 'Attempted openDevTools', { id: contents.id, type, openedInitial: opened });
          } catch (err) {
            logger.warn('devtools', 'openDevTools threw, will fallback', { id: contents.id, error: (err as any)?.message });
          }
          // Attempt 2: force via inspectElement (often triggers devtools creation for guests)
          if (!opened) {
            try {
              contents.inspectElement?.((params as any)?.x || 0, (params as any)?.y || 0);
              setTimeout(() => {
                try {
                  const nowOpen = !!contents.isDevToolsOpened?.();
                  if (!nowOpen) logger.debug('devtools', 'inspectElement fallback did not open DevTools', { id: contents.id });
                } catch { /* noop */ }
              }, 300);
            } catch (err) {
              logger.warn('devtools', 'inspectElement fallback failed', { id: contents.id, error: (err as any)?.message });
            }
            opened = !!contents.isDevToolsOpened?.();
          }
          // Attempt 3: open devtools on owning window (at least provides a console)
          if (!opened) {
            try {
              (owner || mainWindow)?.webContents.openDevTools({ mode: 'right' });
              logger.debug('devtools', 'Opened DevTools on owner window as final fallback', { id: contents.id, type });
            } catch (err) {
              logger.error('devtools', 'Failed all DevTools open attempts', { id: contents.id, type, error: (err as any)?.message });
            }
          }
        } catch { /* noop */ }
      }
    });

    const menu = Menu.buildFromTemplate(template);
    menu.popup({ window: owner });
  });
  contents.on('will-attach-webview', (event, webPreferences, params) => {
    // Enforce controlled preload and disable Node integration in guests
    webPreferences.preload = getWebviewPreloadPath();
    webPreferences.nodeIntegration = false;
    webPreferences.contextIsolation = true;
    webPreferences.sandbox = true;
  });

  contents.on('did-attach-webview', (_event, wc) => {
    try {
      wc.on('did-fail-load', (_e, errorCode, errorDesc, validatedURL, isMainFrame) => {
        // -3 ERR_ABORTED happens for intentional navigations (redirects, programmatic cancellations)
        if (errorCode === -3) return; // suppress noise
        try {
          logger.warn('nav', 'Webview load failure', { errorCode, errorDesc, url: validatedURL, isMainFrame });
        } catch { /* noop */ }
      });
    } catch { /* noop */ }
    // Block non-HTTPS navigations inside webviews
    wc.on('will-navigate', (e, url) => {
      try {
        const u = new URL(url);
  const httpsOnly = !!getActiveSettings().security?.httpsOnly;
  if (httpsOnly && u.protocol !== 'https:') e.preventDefault();
      } catch {
        e.preventDefault();
      }
    });

    // Pop-up blocker: control window.open/new window creation from webviews
    try {
      wc.setWindowOpenHandler(({ url }) => {
        try {
          const u = new URL(url);
          if (u.hostname.endsWith('accounts.google.com')) {
            // Always allow Google authentication popups to open internally.
            return { action: 'allow' };
          }
        } catch { /* noop */ }

        const security = getActiveSettings().security || { blockPopups: true } as any;
        const blockPopups = !!security.blockPopups;
        let origin = '';
        try { origin = new URL(wc.getURL() || '').origin; } catch { origin = ''; }
        const decision = origin ? getPopupDecision(origin) : undefined;
        if (!blockPopups || decision === 'allow') {
          // Open externally (could be enhanced to open internal tab later)
          try { shell.openExternal(url); } catch { /* noop */ }
          return { action: 'deny' } as any; // handled
        }
        if (decision === 'block' || blockPopups) {
          // Record and prompt (only if no remembered block decision)
          recordPopupBlocked(origin, url);
          if (decision !== 'block') {
            try { 
              mainWindow?.webContents.send('popup:prompt', { origin, url }); 
              logger.debug('popup', 'Sent popup prompt', { origin, url });
            } catch (err) { 
              logger.error('popup', 'Failed to send popup prompt', { origin, url, error: err });
            }
          }
          return { action: 'deny' } as any;
        }
        return { action: 'deny' } as any;
      });
    } catch { /* noop */ }
  });
});
