import React, { useEffect, useMemo, useRef, useState } from 'react';
import EthereumProvider from '@walletconnect/ethereum-provider';
// config now comes from settings via preload
// import configJson from '../../config.json';
import { SettingsPage } from './Settings';
import { DownloadsPage } from './Downloads';
import { NotificationsPage } from './NotificationsPage';
import { useTranslation } from 'react-i18next';
import { mapToResourceLang, setupI18n } from '../i18n';

type Tab = {
  id: string;
  title: string;
  url: string;
  // Bridge history between internal pages (kymera://*) and web content
  // If webview history can't handle Back/Forward, use these fallbacks.
  backFallbackUrl?: string | null;
  forwardFallbackUrl?: string | null;
  private?: boolean; // private browsing tab
  groupId?: string; // optional tab group id
};

type TabGroup = {
  id: string;
  title: string;
  colorKey: number; // index into palette
  collapsed?: boolean;
};

type Bookmark = { id: string; title: string; url: string };
type HistoryEntry = { id: string; title: string; url: string; ts: number };

declare global {
  interface Window {
    kymera: {
      getSearchEngine(): Promise<string>;
      setSearchEngine(url: string): Promise<string>;
      getWebviewPreloadPath(): Promise<string>;
  getSettings(): Promise<any>;
  saveSettings(partial: any): Promise<any>;
  clearBrowsingData(what: 'cache' | 'cookies' | 'storage' | 'all'): Promise<boolean>;
  resetSettings(): Promise<any>;
  winMinimize?(): Promise<boolean>;
  winMaximizeOrRestore?(): Promise<boolean>;
  winIsMaximized?(): Promise<boolean>;
  winClose?(): Promise<boolean>;
  getBookmarks?(): Promise<Bookmark[]>;
  saveBookmarks?(items: Bookmark[]): Promise<Bookmark[]>;
  getHistory?(): Promise<HistoryEntry[]>;
  saveHistory?(items: HistoryEntry[]): Promise<HistoryEntry[]>;
      updates?: {
        getState(): Promise<any>;
        getVersion(): Promise<string>;
        check(): Promise<any>;
        download(): Promise<boolean>;
        quitAndInstall(): Promise<boolean>;
        on(event: 'checking'|'available'|'not-available'|'progress'|'downloaded'|'error', cb: (...args:any[])=>void): () => void;
      };
      downloads?: {
        getActive(): Promise<any[]>;
        getHistory(): Promise<any[]>;
        pause(downloadId: string): Promise<boolean>;
        resume(downloadId: string): Promise<boolean>;
        cancel(downloadId: string): Promise<boolean>;
        openFile(downloadId: string): Promise<boolean>;
        showInFolder(downloadId: string): Promise<boolean>;
        remove(downloadId: string): Promise<boolean>;
        clearCompleted(): Promise<boolean>;
        openDownloadsFolder(): Promise<boolean>;
        on(event: 'started'|'progress'|'completed'|'notification', cb: (...args:any[])=>void): () => void;
      };
    };
  }
}

function uid() {
  return Math.random().toString(36).slice(2);
}

export const App: React.FC = () => {
  const { t, i18n } = useTranslation();
  const [tabs, setTabs] = useState<Tab[]>([]);
  const [activeId, setActiveId] = useState<string>('');
  const [searchEngine, setSearchEngine] = useState<string>('https://duckduckgo.com/?q=%s');
  const [webviewPreload, setWebviewPreload] = useState<string>('');
  const webviews = useRef<Record<string, Electron.WebviewTag | null>>({});
  const [addressValue, setAddressValue] = useState<string>('');
  const [sslInfo, setSslInfo] = useState<any | null>(null);
  const [showSslPopover, setShowSslPopover] = useState<boolean>(false);
  const [settings, setSettings] = useState<any>(null);
  // Local vault state and prompts
  const [vaultStatus, setVaultStatus] = useState<{ exists: boolean; unlocked: boolean } | null>(null);
  const [vaultSavePrompt, setVaultSavePrompt] = useState<{ origin: string; username: string; password: string } | null>(null);
  const [vaultAutofillChoices, setVaultAutofillChoices] = useState<{ origin: string; entries: Array<{ username: string; password: string }> } | null>(null);
  // Web3 wallet status
  const [wc, setWc] = useState<EthereumProvider | null>(null);
  const [walletConnected, setWalletConnected] = useState<boolean>(false);
  const [walletAccounts, setWalletAccounts] = useState<string[]>([]);
  const [walletChainId, setWalletChainId] = useState<number | null>(null);
  const preferredWallet = settings?.web3?.preferredWallet || '';
  const primaryAccount = walletAccounts?.[0] || '';
  const shortAddr = useMemo(() => {
    if (!primaryAccount) return '';
    return primaryAccount.length > 10 ? `${primaryAccount.slice(0, 6)}…${primaryAccount.slice(-4)}` : primaryAccount;
  }, [primaryAccount]);
  // Site capability statuses (active in current active webview)
  const [geoActive, setGeoActive] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const [spkActive, setSpkActive] = useState(false); // audio output (playing)
  const [btActive, setBtActive] = useState(false);   // bluetooth in pairing / select flow
  const [pipEnabled, setPipEnabled] = useState<boolean>(false);
  const [pipActive, setPipActive] = useState<boolean>(false);

  // Global print shortcut (Ctrl+P / Cmd+P) -> print active webview
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        // If user holds Shift, force native dialog (power user bypass)
        if (e.shiftKey) {
          const wv = webviews.current[activeId];
          try { (wv as any)?.print?.({ silent: false, printBackground: true }); } catch {}
          return;
        }
        (async () => {
          try {
            const tab = tabs.find(t => t.id === activeId);
            const url = tab?.url || '';
            if (!url.startsWith('http')) {
              const wv = webviews.current[activeId];
              try { (wv as any)?.print?.({ silent: false, printBackground: true }); } catch {}
              return;
            }
            const dataUrl = await (window as any).kymera.print.toPdfDataUrl(url);
            if (!dataUrl) {
              const wv = webviews.current[activeId];
              try { (wv as any)?.print?.({ silent: false, printBackground: true }); } catch {}
              return;
            }
            // Create an internal preview tab with embedded PDF viewer
            const id = uid();
            const previewHtml = `data:text/html;base64,${btoa(`<html><head><title>Print Preview</title><style>body,html{margin:0;padding:0;height:100%;}iframe{border:0;width:100%;height:100%;}</style></head><body><iframe src='${dataUrl}'></iframe></body></html>` )}`;
            setTabs(prev => [...prev, { id, title: 'Print Preview', url: previewHtml }]);
            setActiveId(id);
          } catch {
            const wv = webviews.current[activeId];
            try { (wv as any)?.print?.({ silent: false, printBackground: true }); } catch {}
          }
        })();
      }
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true } as any);
  }, [activeId]);

  // Listen to messages from webview preload for geo/media status
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'geo:active') setGeoActive(true);
      if (data.type === 'geo:inactive') setGeoActive(false);
      if (data.type === 'media:active') {
        setMicActive(!!data.audio);
        setCamActive(!!data.video);
      }
  if (data.type === 'media:inactive') { setMicActive(false); setCamActive(false); }
  if (data.type === 'audio:play') setSpkActive(true);
  if (data.type === 'audio:stop') setSpkActive(false);
  if (data.type === 'bluetooth:active') setBtActive(true);
  if (data.type === 'bluetooth:inactive') setBtActive(false);
      if (data.type === 'pip:state') {
        setPipEnabled(!!data.enabled);
        setPipActive(!!data.active);
      }
      if (data.type === 'pip:changed') {
        setPipActive(!!data.active);
      }
      if (data.type === 'pip:error') {
        // Optional: show a toast later; for now, console for debugging
        try { console.warn('PiP error:', data.message); } catch {}
      }
      if (data.type === 'vault:capture') {
        // Prompt to save captured credentials
        setVaultSavePrompt({ origin: String(data.origin||''), username: String(data.username||''), password: String(data.password||'') });
      }
      if (data.type === 'vault:requestAutofill') {
        // Page is asking for autofill candidates
        (async () => {
          try {
            const st = await (window as any).kymera.vault.status();
            setVaultStatus(st);
            if (!st.unlocked) return;
            const list = await (window as any).kymera.vault.getForOrigin(String(data.origin||''));
            if (Array.isArray(list) && list.length === 1) {
              // Autofill immediately - but validate origin matches current webview
              const wv = webviews.current[activeId];
              if (wv) {
                try {
                  const currentUrl = (wv as any).getURL?.() || '';
                  const currentOrigin = new URL(currentUrl).origin;
                  if (currentOrigin === String(data.origin || '')) {
                    const payload = { __kymera: true, type: 'vault:autofill', entry: { username: list[0].username, password: list[0].password } };
                    try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify(payload)}, '*')`); } catch {}
                  }
                } catch { /* origin mismatch or invalid URL; skip autofill */ }
              }
            } else if (Array.isArray(list) && list.length > 1) {
              setVaultAutofillChoices({ origin: String(data.origin||''), entries: list.map((e:any) => ({ username: e.username, password: e.password })) });
            }
          } catch { /* ignore */ }
        })();
      }
      if (data.type === 'print:preview') {
        (async () => {
          try {
            const u = String(data.url || '');
            if (!u) return;
            const dataUrl = await (window as any).kymera.print.toPdfDataUrl(u);
            if (!dataUrl) return;
            const id = uid();
            const previewHtml = `data:text/html;base64,${btoa(`<html><head><title>Print Preview</title><style>body,html{margin:0;padding:0;height:100%;font:12px sans-serif;}header{background:#222;color:#fff;padding:4px 8px;display:flex;gap:8px;align-items:center}button{cursor:pointer;}iframe{border:0;width:100%;height:calc(100% - 32px);} .sp{flex:1}</style></head><body><header><strong>Print Preview</strong><span class='sp'></span><button onclick=\"print()\">Print</button><button onclick=\"location.href='${u}'\">Open Page</button></header><iframe src='${dataUrl}'></iframe></body></html>` )}`;
            setTabs(prev => [...prev, { id, title: 'Print Preview', url: previewHtml }]);
            setActiveId(id);
          } catch { /* noop */ }
        })();
      }
      if (data.type === 'devtools:toggle') {
        // Use main process IPC to toggle DevTools for webview (more reliable than direct webview API)
        const wv = webviews.current[activeId];
        if (!wv) return;
        try {
          const webContentsId = (wv as any).getWebContentsId?.();
          if (typeof webContentsId === 'number') {
            (window as any).kymera.devtools.toggleWebview(webContentsId);
          } else {
            // Fallback to direct webview API
            if ((wv as any).isDevToolsOpened?.()) (wv as any).closeDevTools?.();
            else (wv as any).openDevTools?.({ mode: 'right' });
          }
        } catch {
          // Final fallback
          try {
            if ((wv as any).isDevToolsOpened?.()) (wv as any).closeDevTools?.();
            else (wv as any).openDevTools?.({ mode: 'right' });
          } catch { /* noop */ }
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // Reset indicators on tab switch
  useEffect(() => {
  setGeoActive(false);
  setMicActive(false);
  setCamActive(false);
  setSpkActive(false);
  setBtActive(false);
  setPipActive(false);
  }, [activeId]);

  // Broadcast current media preferences into the active webview whenever they change
  useEffect(() => {
    const prefs = settings?.media;
    if (!prefs) return;
    const wv = webviews.current[activeId];
    if (!wv) return;
    try {
      (wv as any).executeJavaScript?.(
        `window.postMessage(${JSON.stringify({ __kymera: true, type: 'media:prefs', prefs })}, '*')`
      );
    } catch {}
  }, [activeId, settings?.media]);

  // Query PiP capability/state on tab activation and nav events
  useEffect(() => {
    const wv = webviews.current[activeId];
    if (!wv) return;
    try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify({ __kymera: true, type: 'pip:query' })}, '*')`); } catch {}
  }, [activeId]);
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [showBookmarksBar, setShowBookmarksBar] = useState<boolean>(true);
  const [historyEnabled, setHistoryEnabled] = useState<boolean>(true);
  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [groups, setGroups] = useState<TabGroup[]>([]);
  // Update notification state
  const [updateAvailable, setUpdateAvailable] = useState<boolean>(false);
  const [updateDownloaded, setUpdateDownloaded] = useState<boolean>(false);
  const [showUpdateNotification, setShowUpdateNotification] = useState<boolean>(false);
  // Simple toast notifications (e.g., downloads)
  const [toasts, setToasts] = useState<Array<{ id: string; title: string; message?: string }>>([]);
  // Extended notifications management
  const [notificationHistory, setNotificationHistory] = useState<Array<{ id: string; ts: number; title: string; body?: string; origin?: string }>>([]);
  const [showNotificationPrompt, setShowNotificationPrompt] = useState<{ origin: string; pending: Array<{ title: string; options: any }> } | null>(null);
  const [originPermissions, setOriginPermissions] = useState<Record<string,'granted'|'denied'>>({});
  const [originGeoPermissions, setOriginGeoPermissions] = useState<Record<string,'granted'|'denied'>>({});
  const [showGeoPrompt, setShowGeoPrompt] = useState<string | null>(null);
  const [popupPrompt, setPopupPrompt] = useState<{ origin: string; url: string } | null>(null);
  const [blockedPopups, setBlockedPopups] = useState<Array<{ origin: string; url: string; ts: number }>>([]);
  // Site notification permission (derived from settings.permissions.notifications)
  const notificationPermission = useMemo<NotificationPermission>(() => {
    return settings?.permissions?.notifications ? 'granted' : 'denied';
  }, [settings?.permissions?.notifications]);
  // Bluetooth chooser / pairing state
  const [btSelect, setBtSelect] = useState<{ devices: Array<{ deviceId: string; deviceName: string }> } | null>(null);
  const [btPair, setBtPair] = useState<any | null>(null);
  // derive bluetooth active state when dialogs are open if no explicit events
  useEffect(() => { if (btSelect || btPair) setBtActive(true); else setBtActive(false); }, [btSelect, btPair]);
  // Downloads state
  const [activeDownloadsCount, setActiveDownloadsCount] = useState<number>(0);
  // Apps panel state
  const [showAppsPanel, setShowAppsPanel] = useState<boolean>(false);
  // Floating Apps panel position (persisted)
  const [appsPanelPos, setAppsPanelPos] = useState<{x:number;y:number}>(() => {
    try {
      const raw = localStorage.getItem('appsPanelPos');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.x === 'number' && typeof parsed.y === 'number') return parsed;
      }
    } catch { /* noop */ }
    return { x: 16, y: Math.round(window.innerHeight * 0.5) };
  });
  const appsDragRef = useRef<{ startX:number; startY:number; origX:number; origY:number; dragging:boolean }|null>(null);
  const beginAppsDrag = (e: React.MouseEvent) => {
    e.preventDefault();
    appsDragRef.current = { startX: e.clientX, startY: e.clientY, origX: appsPanelPos.x, origY: appsPanelPos.y, dragging: true };
    window.addEventListener('mousemove', onAppsDragMove);
    window.addEventListener('mouseup', endAppsDrag);
  };
  const onAppsDragMove = (e: MouseEvent) => {
    if (!appsDragRef.current?.dragging) return;
    const dx = e.clientX - appsDragRef.current.startX;
    const dy = e.clientY - appsDragRef.current.startY;
    let nx = appsDragRef.current.origX + dx;
    let ny = appsDragRef.current.origY + dy;
    const pad = 8;
    const panelW = 280;
    const maxX = window.innerWidth - panelW - pad;
    const maxY = window.innerHeight - pad;
    if (nx < pad) nx = pad; if (nx > maxX) nx = maxX;
    if (ny < pad) ny = pad; if (ny > maxY) ny = maxY;
    setAppsPanelPos({ x: nx, y: ny });
  };
  const endAppsDrag = () => {
    if (appsDragRef.current) appsDragRef.current.dragging = false;
    window.removeEventListener('mousemove', onAppsDragMove);
    window.removeEventListener('mouseup', endAppsDrag);
    try { localStorage.setItem('appsPanelPos', JSON.stringify(appsPanelPos)); } catch { /* noop */ }
  };

  // Sync position to CSS variables (avoids inline style rule violation)
  useEffect(() => {
    try {
      document.documentElement.style.setProperty('--apps-panel-x', appsPanelPos.x + 'px');
      document.documentElement.style.setProperty('--apps-panel-y', appsPanelPos.y + 'px');
    } catch { /* noop */ }
  }, [appsPanelPos]);
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(100);
  const [showZoomMenu, setShowZoomMenu] = useState<boolean>(false);
  const GROUP_COLORS = useMemo(() => [
    '#a8c7fa', // blue
    '#f6a8a8', // red
    '#fbdc96', // yellow
    '#a8f0c5', // green
    '#e3b8ff', // purple
    '#ffbfef', // pink
    '#bce1ff', // cyan
    '#d2d2d2', // gray
  ], []);
  function colorKeyFor(hex?: string): number { if (!hex) return 0; const i = GROUP_COLORS.indexOf(hex); return i >= 0 ? i : 0; }

  useEffect(() => {
    (async () => {
      const s = await window.kymera.getSettings();
      setSettings(s);
  try { setOriginPermissions(s.notificationsOrigins || {}); } catch {}
  try { setOriginGeoPermissions(s.locationOrigins || {}); } catch {}
      setSearchEngine(s.searchEngine || 'https://duckduckgo.com/?q=%s');
      const preload = await window.kymera.getWebviewPreloadPath();
      setWebviewPreload(preload);
      // Bookmarks
      try {
        setBookmarks((s.bookmarks || []) as Bookmark[]);
        setShowBookmarksBar(s.showBookmarksBar !== false);
      } catch {}
      // History
      try {
        setHistoryEnabled(s.historyEnabled !== false);
        setHistoryItems((s.history || []) as HistoryEntry[]);
      } catch {}
  // Apply theme override: default to light if unset; remove attribute for system to follow OS
  const root = document.documentElement;
  const chosen = s.theme || 'light';
  if (chosen === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', chosen);
      // Startup behavior
      // First-run language confirmation
      try {
        const langSel = s.language || 'system';
        const confirmed = !!s.languageConfirmed;
        const systemLocale = navigator.language || 'en-US';
        const initialLoc = (langSel === 'system' ? systemLocale : langSel);
        i18n.changeLanguage(mapToResourceLang(initialLoc));
        if (!confirmed) {
          const prompt = t('Use {{lang}} as your language? Click Cancel to switch to English.', { lang: systemLocale }) || `Use ${systemLocale} as your language? Click Cancel to switch to English.`;
          const choice = window.confirm(prompt);
          const newSel = choice ? 'system' : 'en-US';
          const newLoc = (newSel === 'system' ? systemLocale : newSel);
          i18n.changeLanguage(mapToResourceLang(newLoc));
          try { await window.kymera.saveSettings({ language: newSel, languageConfirmed: true }); } catch {}
        }
      } catch { /* noop */ }

      if (s.startup?.mode === 'restore' && Array.isArray(s.lastSessionTabs) && s.lastSessionTabs.length) {
        // Restore groups first (if any)
        const savedGroups = (s as any).lastSessionGroups as any[] | undefined;
        if (Array.isArray(savedGroups)) {
          // Normalize older shape with `color` hex into palette index
          const norm = savedGroups.map(g => ({
            id: g.id,
            title: g.title || (t('Group') || 'Group'),
            colorKey: typeof g.colorKey === 'number' ? g.colorKey : colorKeyFor(g.color),
            collapsed: !!g.collapsed,
          } as TabGroup));
          setGroups(norm);
        }
        const mapping: Array<{ groupId?: string }> = Array.isArray((s as any).lastSessionTabGroups) ? (s as any).lastSessionTabGroups : [];
        s.lastSessionTabs.forEach((u: string) => newTab(u));
        // Assign groups to restored tabs on next tick to ensure tabs state is populated
        setTimeout(() => {
          setTabs(prev => prev.map((t, i) => ({ ...t, groupId: mapping[i]?.groupId })));
        }, 0);
      } else if (s.startup?.mode === 'custom' && Array.isArray(s.startup.urls) && s.startup.urls.length) {
        s.startup.urls.forEach((u: string, idx: number) => newTab(idx === 0 ? u : u));
      } else {
        newTab('home');
      }
    })();
  }, []);

  // Propagate theme to active webview via prefers-color-scheme emulation
  const propagateThemeToWebview = (wv: any, theme: string) => {
    if (!wv) return;
    const apply = async () => {
      try {
        if (theme === 'system') {
          // Reset to system theme without forcing a reload (avoid ERR_ABORTED during navigation)
          console.log('Kymera: Resetting theme to system for webview');
            await wv.executeJavaScript(`(() => {
              try {
                if(window.__kymeraForcedScheme) {
                  document.documentElement.removeAttribute('data-forced-color-scheme');
                  delete window.__kymeraForcedScheme;
                }
                if(window.__kymeraOriginalMatchMedia) {
                  window.matchMedia = window.__kymeraOriginalMatchMedia;
                  delete window.__kymeraOriginalMatchMedia;
                }
                console.log('Kymera: System theme restored (no reload)');
              } catch(e) { console.log('Kymera: Error resetting theme:', e); }
            })()`);
        } else {
          const scheme = theme === 'dark' ? 'dark' : 'light';
          console.log(`Kymera: Forcing theme to ${scheme} for webview`);
          const script = `(() => {
            try {
              console.log('Kymera: Injecting ${scheme} theme override');
              // Set forced scheme marker
              document.documentElement.setAttribute('data-forced-color-scheme', '${scheme}');
              
              // Add color-scheme meta if missing
              if(!document.querySelector('meta[name="color-scheme"]')) {
                const meta = document.createElement('meta');
                meta.name = 'color-scheme';
                meta.content = 'light dark';
                document.head.appendChild(meta);
                console.log('Kymera: Added color-scheme meta tag');
              }
              
              // Override matchMedia for prefers-color-scheme
              if(!window.__kymeraOriginalMatchMedia) {
                window.__kymeraOriginalMatchMedia = window.matchMedia;
                console.log('Kymera: Backing up original matchMedia');
              }
              
              window.matchMedia = function(query) {
                if(/prefers-color-scheme/.test(query)) {
                  const isDarkQuery = /dark/.test(query);
                  const isLightQuery = /light/.test(query);
                  const shouldMatch = ('${scheme}' === 'dark' && isDarkQuery) || ('${scheme}' === 'light' && isLightQuery);
                  console.log('Kymera: matchMedia override - query:', query, 'shouldMatch:', shouldMatch);
                  
                  return {
                    matches: shouldMatch,
                    media: query,
                    onchange: null,
                    addListener: function() {},
                    removeListener: function() {},
                    addEventListener: function() {},
                    removeEventListener: function() {},
                    dispatchEvent: function() { return false; }
                  };
                }
                return window.__kymeraOriginalMatchMedia(query);
              };
              
              window.__kymeraForcedScheme = '${scheme}';
              
              // Trigger any existing media query listeners
              const event = new Event('change');
              document.dispatchEvent(event);
              window.dispatchEvent(event);
              console.log('Kymera: Theme injection complete for ${scheme}');
              
            } catch(e) {
              console.log('Kymera theme injection error:', e);
            }
          })()`;
          await wv.executeJavaScript(script);
        }
      } catch (err) {
        console.log('Theme propagation error:', err);
      }
    };
    apply();
  };

  useEffect(() => {
    if (!activeId || !settings?.theme) return;
    const wv = webviews.current[activeId];
    propagateThemeToWebview(wv, settings.theme);
  }, [settings?.theme, activeId]);

  // Bridge webview Notification API requests with per-origin permissions & history
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'notifications:queryPermission') {
        try {
          const origin = String(data.origin || '');
          let perm: NotificationPermission = notificationPermission;
          if (origin && originPermissions[origin]) perm = originPermissions[origin] as NotificationPermission;
          (window as any).postMessage({ __kymera: true, type: 'notifications:permission', id: data.id, permission: perm }, '*');
        } catch {}
      } else if (data.type === 'notifications:show') {
        const origin = (() => { try { return new URL(String(data.options?.origin || '')).origin; } catch { return String(data.options?.origin||''); } })();
        const eff = origin && originPermissions[origin] ? originPermissions[origin] : notificationPermission;
        if (eff === 'granted') {
          try { (window as any).kymera.notifications.show(String(data.title||''), { ...(data.options||{}), origin, id: data.id }); } catch {}
          try {
            const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            setToasts(prev => prev.concat([{ id, title: String(data.title||''), message: String(data.options?.body||'') }]));
            setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 5000);
          } catch {}
          (async () => { try { const h = await (window as any).kymera.notifications.history(); setNotificationHistory(h); } catch {} })();
        } else if (notificationPermission === 'granted' && origin && !originPermissions[origin]) {
          // Prompt user to allow/deny for this origin (queue pending)
            setShowNotificationPrompt(prev => {
              const pending = prev && prev.origin === origin ? prev.pending.concat([{ title: data.title, options: data.options }]) : [{ title: data.title, options: data.options }];
              return { origin, pending };
            });
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [notificationPermission, originPermissions]);

  // Load notification history initially
  useEffect(() => { (async () => { try { const h = await (window as any).kymera.notifications.history(); setNotificationHistory(h); } catch {} })(); }, []);
  // Listen for geolocation prompt requests (bridged via preload postMessage)
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'geo:prompt') {
        const o = String(data.origin || '');
        if (o && !originGeoPermissions[o]) setShowGeoPrompt(o);
      }
      if (data.type === 'popup:prompt') {
        try {
          const origin = String(data.origin||'');
          const url = String(data.url||'');
          setPopupPrompt({ origin, url });
          setBlockedPopups(prev => prev.concat([{ origin, url, ts: Date.now() }]).slice(-20));
        } catch {}
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [originGeoPermissions]);

  // Track maximize/restore state to update the icon
  useEffect(() => {
    (async () => {
      try { const v = await window.kymera.winIsMaximized?.(); setIsMaximized(!!v); } catch {}
    })();
    const handler = (ev: MessageEvent) => {
      const data = (ev.data || {});
      if (!data || !data.__kymera) return;
      if (data.type === 'win:isMaximized') setIsMaximized(!!data.value);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  // Open "View Page Source" in a new tab instead of replacing UI (message bridged via preload)
  useEffect(() => {
    const handler = (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'open-view-source') {
        const url = String(data.url || '');
        if (!url) return;
        const src = `view-source:${url}`;
        const id = uid();
  const tabObj: Tab = { id, title: (t('Page Source') || 'Page Source'), url: src } as Tab;
  setTabs((prev) => [...prev, tabObj]);
  setActiveId(id);
  setAddressValue(src);
      } else if (data.type === 'open-view-source:active') {
        const active = tabs.find(t => t.id === activeId);
        const url = active?.url || '';
        if (!url || url.startsWith('kymera://')) return;
        const src = `view-source:${url}`;
        const id = uid();
  const tabObj: Tab = { id, title: (t('Page Source') || 'Page Source'), url: src } as Tab;
  setTabs((prev) => [...prev, tabObj]);
  setActiveId(id);
  setAddressValue(src);
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [activeId, tabs]);

  // WalletConnect provider initializer (lazy)
  const ensureWalletProvider = useMemo(() => {
    return async () => {
      if (wc) return wc;
      const pid: string | undefined = settings?.web3?.walletConnectProjectId;
      if (!pid) throw new Error('WalletConnect Project ID not set');
      const chains: number[] = settings?.web3?.chains || [1];
      const provider = await EthereumProvider.init({
        projectId: pid,
        showQrModal: true,
        chains,
        optionalChains: chains as any,
      } as any);
      // Attach listeners once
      (provider as any).on?.('accountsChanged', (accounts: string[]) => {
        setWalletAccounts(accounts || []);
        setWalletConnected((accounts || []).length > 0);
        // Broadcast to all webviews
        broadcastWalletEvent('accountsChanged', accounts || []);
      });
      (provider as any).on?.('chainChanged', (chainId: number | string) => {
        const cid = typeof chainId === 'string' ? parseInt(String(chainId), 16) || parseInt(String(chainId), 10) || null : chainId;
        setWalletChainId(cid as number | null);
        broadcastWalletEvent('chainChanged', chainId);
      });
      (provider as any).on?.('disconnect', () => {
        setWalletConnected(false);
        setWalletAccounts([]);
        setWalletChainId(null);
        broadcastWalletEvent('disconnect', {});
      });
      setWc(provider as EthereumProvider);
      return provider as EthereumProvider;
    };
  }, [wc, settings?.web3?.walletConnectProjectId, settings?.web3?.chains]);

  // Helper to broadcast wallet events into all active webviews (dApps)
  const broadcastWalletEvent = (event: string, params: any) => {
    try {
      Object.values(webviews.current).forEach((wv) => {
        if (!wv) return;
        (wv as any).executeJavaScript?.(
          `window.postMessage(${JSON.stringify({ __kymera: true, type: 'wc:event', event, params })}, '*')`
        );
      });
    } catch { /* noop */ }
  };

  // Explicit actions for Settings UI
  const connectWallet = async (_preferred?: string) => {
    const provider = await ensureWalletProvider();
    try {
      const accounts = await (provider as any).enable?.();
      if (Array.isArray(accounts)) {
        setWalletAccounts(accounts);
        setWalletConnected(accounts.length > 0);
      } else {
        const accs = await (provider as any).request?.({ method: 'eth_accounts' });
        setWalletAccounts(Array.isArray(accs) ? accs : []);
        setWalletConnected((accs || []).length > 0);
      }
      const cid = await (provider as any).request?.({ method: 'eth_chainId' }).catch(() => null);
      if (cid) setWalletChainId(typeof cid === 'string' ? parseInt(cid, 16) || parseInt(cid, 10) : cid);
      // Broadcast initial state
      broadcastWalletEvent('accountsChanged', Array.isArray(accounts) ? accounts : walletAccounts);
      if (cid) broadcastWalletEvent('chainChanged', cid);
    } catch (err) {
      // User closed modal or error
    }
  };

  const disconnectWallet = async () => {
    try { await (wc as any)?.disconnect?.(); } catch {}
    setWalletConnected(false);
    setWalletAccounts([]);
    setWalletChainId(null);
    broadcastWalletEvent('disconnect', {});
  };

  // Listen for update events and show notifications
  useEffect(() => {
    const setupUpdateListeners = () => {
      try {
        const kymera = (window as any).kymera;
        if (!kymera?.updates?.on) return;

        const offAvailable = kymera.updates.on('available', () => {
          setUpdateAvailable(true);
          setShowUpdateNotification(true);
        });
        
        const offDownloaded = kymera.updates.on('downloaded', () => {
          setUpdateDownloaded(true);
          setUpdateAvailable(false);
          setShowUpdateNotification(true);
        });

        const offNotAvailable = kymera.updates.on('not-available', () => {
          setUpdateAvailable(false);
          setUpdateDownloaded(false);
          setShowUpdateNotification(false);
        });

        return () => {
          offAvailable?.();
          offDownloaded?.();
          offNotAvailable?.();
        };
      } catch {
        return () => {};
      }
    };

    return setupUpdateListeners();
  }, []);

  // Listen for download events
  useEffect(() => {
    const setupDownloadListeners = () => {
      try {
        const kymera = (window as any).kymera;
        if (!kymera?.downloads?.on) return;

        const offStarted = kymera.downloads.on('started', () => {
          updateActiveDownloadsCount();
        });
        
        const offCompleted = kymera.downloads.on('completed', () => {
          updateActiveDownloadsCount();
        });

        // Show toast notifications from main (already localized there)
        const offNotification = kymera.downloads.on('notification', (payload: any) => {
          try {
            const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
            const title = String(payload?.title || '');
            const message = String(payload?.message || '');
            setToasts((prev) => prev.concat([{ id, title, message }]));
            // Auto-dismiss after 5s
            setTimeout(() => {
              setToasts((prev) => prev.filter((t) => t.id !== id));
            }, 5000);
          } catch { /* noop */ }
        });

        return () => {
          offStarted?.();
          offCompleted?.();
          offNotification?.();
        };
      } catch {
        return () => {};
      }
    };

    const updateActiveDownloadsCount = async () => {
      try {
        const active = await (window as any).kymera.downloads?.getActive?.() || [];
        setActiveDownloadsCount(active.length);
      } catch {
        setActiveDownloadsCount(0);
      }
    };

    updateActiveDownloadsCount();
    return setupDownloadListeners();
  }, []);

  // Bluetooth selection and pairing events from main (bridged via preload)
  useEffect(() => {
    try {
      const offSel = (window as any).kymera?.bluetooth?.onSelectRequest?.((payload: any) => setBtSelect(payload));
      const offPair = (window as any).kymera?.bluetooth?.onPairingRequest?.((details: any) => setBtPair(details));
      return () => { try { offSel?.(); offPair?.(); } catch {} };
    } catch { return () => {}; }
  }, []);

  // Developer helper: expose update notification test functions to window for demo
  useEffect(() => {
    if (process.env.NODE_ENV === 'development') {
      (window as any).__kymeraUpdateDemo = {
        showAvailable: () => {
          setUpdateAvailable(true);
          setUpdateDownloaded(false);
          setShowUpdateNotification(true);
        },
        showDownloaded: () => {
          setUpdateAvailable(false);
          setUpdateDownloaded(true);
          setShowUpdateNotification(true);
        },
        hide: () => {
          setUpdateAvailable(false);
          setUpdateDownloaded(false);
          setShowUpdateNotification(false);
        }
      };
    }
  }, []);

  // Sync history when changed elsewhere (e.g., Settings clear)
  useEffect(() => {
    const handler = async (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'history:changed') {
        try {
          const s = await window.kymera.getSettings();
          setHistoryItems((s.history || []) as HistoryEntry[]);
          setHistoryEnabled(s.historyEnabled !== false);
        } catch {}
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);
  
  // Single window message bridge for WalletConnect
  useEffect(() => {
    const handler = async (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
    if (data.type === 'i18n:changed') {
        (async () => {
          try {
            const language = String(data.language || 'system');
            const loc = language === 'system' ? (navigator.language || 'en-US') : language;
            const target = mapToResourceLang(loc || 'en-US');
            await setupI18n(target); // ensures resources loaded before switching
          } catch { /* noop */ }
        })();
        return;
      }
      if (data.type === 'wc:request') {
        const { id, method, params } = data.payload || {};
        const wv = webviews.current[activeId];
        if (!wv) return;
        try {
          let provider = wc;
          if (!provider) {
            // Lazy-init and connect on demand when a dApp requests accounts
            provider = await ensureWalletProvider();
            if (method === 'eth_requestAccounts' || method === 'eth_accounts') {
              try { await (provider as any).enable?.(); } catch {}
            }
          }
          if (!provider) throw new Error('Wallet not connected');
          const result = await (provider as any).request({ method, params });
          (wv as any).executeJavaScript?.(
            `window.postMessage(${JSON.stringify({ __kymera: true, type: 'wc:response', id, result })}, '*')`
          );
        } catch (err: any) {
          (wv as any).executeJavaScript?.(
            `window.postMessage(${JSON.stringify({ __kymera: true, type: 'wc:response', id, error: { message: err?.message || String(err) } })}, '*')`
          );
        }
      }
      // From TLS interstitial: request insecure bypass then reload
      else if (data.type === 'tls:bypass') {
        try {
          const targetUrl = String(data.url || '');
          const ok = await (window as any).kymera.allowInsecureForUrl?.(targetUrl);
          const wv = webviews.current[activeId];
          if (ok && wv) {
            try { (wv as any).loadURL?.(targetUrl); } catch {}
          }
        } catch { /* noop */ }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [activeId, wc, ensureWalletProvider]);

  // When language changes, retitle internal tabs (kymera://* and view-source:)
  useEffect(() => {
    try {
      setTabs(prev => prev.map(tab => {
        const u = tab.url || '';
        if (u.startsWith('kymera://') || u.startsWith('view-source:')) {
          return { ...tab, title: titleForUrl(u) };
        }
        return tab;
      }));
    } catch { /* noop */ }
  }, [i18n.language]);

  function titleForUrl(u: string) {
  if (u.startsWith('view-source:')) return t('Page Source') || 'Page Source';
  if (u === 'kymera://settings') return t('Settings') || 'Settings';
  if (u === 'kymera://downloads') return t('Downloads') || 'Downloads';
  if (u === 'kymera://notifications') return t('Notifications') || 'Notifications';
  if (u === 'kymera://history') return t('History') || 'History';
  if (u === 'kymera://home') return t('Home') || 'Home';
    // For external pages, prefer document-provided titles (handled in event listeners)
  return t('Tab') || 'Tab';
  }

  function sanitizeTitle(raw: string, url?: string): string {
    let t = (raw || '').trim();
  if (!t && url?.startsWith('view-source:')) return i18n.t('Page Source') || 'Page Source';
    // DuckDuckGo: "<query> at DuckDuckGo"
    t = t.replace(/\s+at\s+DuckDuckGo$/i, '');
    // Google search: "<query> - Google Search" or " - Google"
    t = t.replace(/\s+-\s+Google\s*Search$/i, '');
    t = t.replace(/\s+-\s+Google$/i, '');
    // Bing/Yahoo common patterns
    t = t.replace(/\s+-\s+Bing$/i, '');
    t = t.replace(/\s+-\s+Yahoo(\s+Search\s+Results)?$/i, '');
    // Trim separators if we ended up with an empty/short token
    t = t.replace(/^[-–|•\s]+/, '').replace(/[-–|•\s]+$/, '').trim();
    // Fallback if empty
    if (!t) {
      if (url?.startsWith('view-source:')) return 'Page Source';
      try {
        if (url && url.startsWith('http')) return new URL(url).hostname.replace(/^www\./, '');
      } catch {}
      return 'Tab';
    }
    // Capitalize the first alphabetical character
    const idx = t.search(/[A-Za-z]/);
    if (idx >= 0) {
      t = t.slice(0, idx) + t.charAt(idx).toUpperCase() + t.slice(idx + 1);
    }
    return t;
  }

  function isInternalUrl(u: string | undefined) {
    return !!u && u.startsWith('kymera://');
  }

  function isPdfUrl(u: string | undefined) {
    if (!u) return false;
    try {
      // Allow view-source: to pass through
      if (u.startsWith('view-source:')) return false;
      const url = new URL(u, 'https://example.com');
      const pathname = url.pathname || '';
      return /\.pdf$/i.test(pathname);
    } catch {
      return false;
    }
  }

  function isRecordableUrl(u: string | undefined) {
    if (!u) return false;
    if (isInternalUrl(u)) return false;
    if (u.startsWith('view-source:')) return false;
    return /^https?:\/\//i.test(u);
  }

  function newTab(url?: string) {
    const id = uid();
    const home = settings?.homepage || 'kymera://home';
    const u = url === 'home' ? home : (url || home);
    // Ensure only one Settings tab
    if (u === 'kymera://settings') {
      const existing = tabs.find(t => t.url === 'kymera://settings');
      if (existing) {
        setActiveId(existing.id);
        return;
      }
    }

    // Ensure only one Downloads tab
    if (u === 'kymera://downloads') {
      const existing = tabs.find(t => t.url === 'kymera://downloads');
      if (existing) {
        setActiveId(existing.id);
        return;
      }
    }
    // Ensure only one History tab
    if (u === 'kymera://history') {
      const existing = tabs.find(t => t.url === 'kymera://history');
      if (existing) {
        setActiveId(existing.id);
        return;
      }
    }
  const t: Tab = { id, title: titleForUrl(u) || 'New Tab', url: u, backFallbackUrl: null, forwardFallbackUrl: null };
    setTabs((prev) => [...prev, t]);
    setActiveId(id);
  setAddressValue('');
  }

  function newPrivateTab(url?: string) {
    const id = uid();
    const home = settings?.homepage || 'kymera://home';
    const u = url === 'home' ? home : (url || home);
    const t: Tab = { id, title: titleForUrl(u) || 'New Tab', url: u, backFallbackUrl: null, forwardFallbackUrl: null, private: true };
    setTabs((prev) => [...prev, t]);
    setActiveId(id);
    setAddressValue('');
  }

  function closeTab(id: string) {
    const tabToClose = tabs.find(t => t.id === id);
    setTabs((prev) => prev.filter((t) => t.id !== id));
    if (activeId === id) {
      const remaining = tabs.filter((t) => t.id !== id);
      setActiveId(remaining[0]?.id || '');
  setAddressValue('');
    }
    // If this was a private tab, clear its session partition (cookies, cache, storage)
    if (tabToClose?.private) {
      try {
        const part = `kymera-private-${id}`;
        (window as any).kymera.clearPartition?.(part);
      } catch { /* noop */ }
    }
    // Cleanup empty groups (no tabs reference them)
    setTimeout(() => {
  setGroups(prev => prev.filter(g => tabs.some(t => t.id !== id && t.groupId === g.id)));
    }, 0);
  }

  function navigate(input: string) {
    let finalUrl = '';
    const trimmed = (input || '').trim();
    // Treat internal schemes and view-source as direct navigations
    if (trimmed.startsWith('kymera://') || trimmed.startsWith('view-source:')) {
      finalUrl = trimmed;
    } else if (/^https?:\/\//i.test(trimmed)) {
      // If it's a direct PDF, route to the internal viewer
      if (isPdfUrl(trimmed)) {
        finalUrl = `kymera://pdf?src=${encodeURIComponent(trimmed)}`;
      } else {
        finalUrl = trimmed;
      }
    } else if (/^\w+\.[a-z]{2,}/i.test(trimmed)) {
      const direct = `https://${trimmed}`;
      finalUrl = isPdfUrl(direct) ? `kymera://pdf?src=${encodeURIComponent(direct)}` : direct;
    } else {
      finalUrl = searchEngine.replace('%s', encodeURIComponent(trimmed));
    }
    // If HTTPS-Only mode is enabled, upgrade http:// to https:// before navigating
    try {
      if (settings?.security?.httpsOnly && /^http:\/\//i.test(finalUrl)) {
        finalUrl = finalUrl.replace(/^http:\/\//i, 'https://');
      }
    } catch { /* noop */ }
    const wasInternal = isInternalUrl(activeTab?.url);
    const goesInternal = isInternalUrl(finalUrl);
    const prevUrl = activeTab?.url || null;
    
    setTabs((prev) => prev.map((t) => {
      if (t.id !== activeId) return t;
      if (wasInternal && !goesInternal) {
        // Internal -> External: allow Back to return to internal
        return { ...t, url: finalUrl, backFallbackUrl: prevUrl, forwardFallbackUrl: null };
      }
      if (!wasInternal && goesInternal) {
        // External -> Internal: allow Back to return to external
        return { ...t, url: finalUrl, backFallbackUrl: prevUrl, forwardFallbackUrl: null, title: titleForUrl(finalUrl) };
      }
      // External -> External or Internal -> Internal
      return { ...t, url: finalUrl, title: goesInternal ? titleForUrl(finalUrl) : t.title };
    }));
    
    const wv = webviews.current[activeId];
  if (wv && !goesInternal) {
      wv.loadURL(finalUrl).catch(() => {/* ignore */});
    }
    
    // Always update address bar - empty for internal pages, URL for external
    setAddressValue(goesInternal ? '' : finalUrl);
    
    // Force re-render by updating tab state immediately for internal pages
    if (goesInternal) {
      setTabs((prev) => prev.map((t) => (t.id === activeId ? { ...t, title: titleForUrl(finalUrl) } : t)));
    } else {
      // For direct URL entries, record now (skip in private tabs)
      if (!activeTab?.private) recordHistory(finalUrl);
    }
  }

  const activeTab = useMemo(() => tabs.find((t) => t.id === activeId), [tabs, activeId]);

  // Recompute nav state when switching tabs or URL changes
  useEffect(() => {
    const wv = webviews.current[activeId];
    const internal = isInternalUrl(activeTab?.url);
    if (!wv) {
      // Internal page
      setCanBack(!!activeTab?.backFallbackUrl);
      setCanForward(!!activeTab?.forwardFallbackUrl);
  setAddressValue(internal ? '' : (activeTab?.url || ''));
      return;
    }
    try {
      const back = !!wv.canGoBack() || !!activeTab?.backFallbackUrl;
      const fwd = !!wv.canGoForward() || !!activeTab?.forwardFallbackUrl;
      setCanBack(back);
      setCanForward(fwd);
    } catch {
      setCanBack(!!activeTab?.backFallbackUrl);
      setCanForward(!!activeTab?.forwardFallbackUrl);
    }
  }, [activeId, activeTab?.url]);

  // Close SSL popover on tab/url change and fetch fresh info for HTTPS pages when opened
  useEffect(() => {
    setShowSslPopover(false);
    setSslInfo(null);
  }, [activeId, activeTab?.url]);

  useEffect(() => {
    const onDocClick = () => { 
      setShowSslPopover(false); 
      setThemeMenuOpen(false); 
      setShowZoomMenu(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  function goBack() {
    const wv = webviews.current[activeId];
    const currentUrl = activeTab?.url || '';
    const internal = isInternalUrl(currentUrl);
    if (wv && !internal && wv.canGoBack()) { wv.goBack(); return; }
    const fallback = activeTab?.backFallbackUrl || null;
    if (fallback) {
      const toInternal = isInternalUrl(fallback);
      const targetId = activeId;
      setTabs(prev => prev.map(t => {
        if (t.id !== targetId) return t;
        return {
          ...t,
          url: fallback,
          title: titleForUrl(fallback),
          // After going back via fallback, allow Forward to return to where we came from
          forwardFallbackUrl: currentUrl,
          backFallbackUrl: null,
        };
      }));
      if (!toInternal) {
        const wv2 = webviews.current[activeId];
        if (wv2) { try { wv2.loadURL(fallback); } catch {} }
        setAddressValue(fallback);
      } else {
        setAddressValue('');
      }
      return;
    }
  }

  function goForward() {
    const wv = webviews.current[activeId];
    const currentUrl = activeTab?.url || '';
    const internal = isInternalUrl(currentUrl);
    if (wv && !internal && wv.canGoForward()) { wv.goForward(); return; }
    const fallback = activeTab?.forwardFallbackUrl || null;
    if (fallback) {
      const toInternal = isInternalUrl(fallback);
      const targetId = activeId;
      setTabs(prev => prev.map(t => {
        if (t.id !== targetId) return t;
        return {
          ...t,
          url: fallback,
          title: titleForUrl(fallback),
          backFallbackUrl: currentUrl,
          forwardFallbackUrl: null,
        };
      }));
      if (!toInternal) {
        const wv2 = webviews.current[activeId];
        if (wv2) { try { wv2.loadURL(fallback); } catch {} }
        setAddressValue(fallback);
      } else {
        setAddressValue('');
      }
      return;
    }
  }

  function refresh() {
    const wv = webviews.current[activeId];
    if (wv) wv.reload();
  }

  function goHome() {
    const home = settings?.homepage || 'kymera://home';
    // Use navigate to apply correct fallback semantics
    navigate(home);
  }

  // Persist last session tabs for restore
  useEffect(() => {
    const nonPrivate = tabs.filter(t => !t.private);
    const urls = nonPrivate.map(t => t.url);
    const tabGroups = nonPrivate.map(t => ({ groupId: t.groupId }));
  const used = new Set((nonPrivate.map(t => t.groupId).filter(Boolean) as string[]));
  const groupsToSave = groups.filter(g => used.has(g.id));
    window.kymera.saveSettings({ lastSessionTabs: urls, lastSessionGroups: groupsToSave, lastSessionTabGroups: tabGroups }).catch(() => {});
  }, [tabs, groups]);

  // Persist bookmarks bar visibility
  useEffect(() => {
    window.kymera.saveSettings({ showBookmarksBar }).catch(() => {});
  }, [showBookmarksBar]);

  // Persist history enabled flag
  useEffect(() => {
    window.kymera.saveSettings({ historyEnabled }).catch(() => {});
  }, [historyEnabled]);

  function toggleBookmarksBar() {
    setShowBookmarksBar(v => !v);
  }

  function addBookmarkForActive() {
    const t = activeTab;
    if (!t) return;
    if (t.url.startsWith('kymera://')) return; // don't bookmark internal pages
    const exists = bookmarks.some(b => b.url === t.url);
    if (exists) return;
    const title = (t.title && t.title !== 'Tab') ? t.title : (() => {
      try { return new URL(t.url).hostname.replace(/^www\./,''); } catch { return t.url; }
    })();
    const next = [...bookmarks, { id: uid(), title, url: t.url }];
    setBookmarks(next);
    window.kymera.saveBookmarks?.(next).catch(() => {});
  }

  function toggleBookmarkForActive() {
    const t = activeTab;
    if (!t) return;
    if (t.url.startsWith('kymera://') || t.url.startsWith('view-source:')) return;
    const exists = bookmarks.some(b => b.url === t.url);
    if (exists) removeBookmark(t.url);
    else addBookmarkForActive();
  }

  function removeBookmark(url: string) {
    const next = bookmarks.filter(b => b.url !== url);
    setBookmarks(next);
    window.kymera.saveBookmarks?.(next).catch(() => {});
  }

  function openBookmark(b: Bookmark) {
    navigate(b.url);
  }

  function recordHistory(url: string, title?: string) {
    if (!historyEnabled) return;
    if (!isRecordableUrl(url)) return;
    const ts = Date.now();
    // Avoid immediate duplicates (same URL within last 10 seconds)
    const last = historyItems[0];
    if (last && last.url === url && (ts - last.ts) < 10_000) return;
    const entry: HistoryEntry = { id: uid(), url, ts, title: sanitizeTitle(title || '', url) };
    const next = [entry, ...historyItems].slice(0, 2000); // cap to 2k recent
    setHistoryItems(next);
    window.kymera.saveHistory?.(next).catch(() => {});
  }

  // Apply zoom to all webviews when settings change
  useEffect(() => {
    const z = settings?.zoom;
    if (typeof z !== 'number') return;
    const all = Object.values(webviews.current).filter(Boolean) as Electron.WebviewTag[];
    for (const wv of all) {
      if (wv && wv.setZoomFactor) {
        try { wv.setZoomFactor(z); } catch {}
      }
    }
  }, [settings?.zoom]);

  // Initialize zoom level from settings
  useEffect(() => {
    const savedZoom = settings?.zoom || 1;
    setZoomLevel(Math.round(savedZoom * 100));
  }, [settings?.zoom]);

  // Apply zoom to webview when tab changes
  useEffect(() => {
    const wv = webviews.current[activeId];
    if (wv && wv.setZoomFactor) {
      const zoomFactor = zoomLevel / 100;
      try { 
        wv.setZoomFactor(zoomFactor); 
      } catch {}
    }
  }, [activeId, zoomLevel]);

  const handleZoomChange = (newZoomLevel: number) => {
    setZoomLevel(newZoomLevel);
    const zoomFactor = newZoomLevel / 100;
    
    // Apply to all open webviews
    const all = Object.values(webviews.current).filter(Boolean) as Electron.WebviewTag[];
    for (const wv of all) {
      if (wv && wv.setZoomFactor) {
        try { wv.setZoomFactor(zoomFactor); } catch {}
      }
    }
    
    // Optimistically update local settings and persist
    try { setSettings((prev: any) => ({ ...(prev||{}), zoom: zoomFactor })); } catch {}
    window.kymera.saveSettings({ zoom: zoomFactor }).catch(() => {});
    // Broadcast so Settings/others can react
    try { window.postMessage({ __kymera: true, type: 'zoom:changed', zoom: zoomFactor }, '*'); } catch {}
    
    // Close zoom menu
    setShowZoomMenu(false);
  };

  const resetZoom = () => {
    handleZoomChange(100);
  };

  const zoomIn = () => {
    const presetLevels = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
    const currentIndex = presetLevels.findIndex(level => level >= zoomLevel);
    if (currentIndex < presetLevels.length - 1) {
      handleZoomChange(presetLevels[currentIndex + 1]);
    }
  };

  const zoomOut = () => {
    const presetLevels = [25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500];
    const currentIndex = presetLevels.findIndex(level => level >= zoomLevel);
    if (currentIndex > 0) {
      handleZoomChange(presetLevels[currentIndex - 1]);
    }
  };

  // Handle keyboard shortcuts for zoom
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '=' || e.key === '+') {
          e.preventDefault();
          zoomIn();
        } else if (e.key === '-' || e.key === '_') {
          e.preventDefault();
          zoomOut();
        } else if (e.key === '0') {
          e.preventDefault();
          resetZoom();
        }
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [zoomLevel]);

  // Listen for zoom changes from Settings and apply immediately
  useEffect(() => {
    const onMsg = (ev: MessageEvent) => {
      const data = ev.data || {};
      if (!data || !data.__kymera) return;
      if (data.type === 'zoom:changed') {
        const factor = typeof data.zoom === 'number' ? data.zoom : undefined;
        if (typeof factor !== 'number') return;
        setZoomLevel(Math.round(factor * 100));
        try { setSettings((prev: any) => ({ ...(prev||{}), zoom: factor })); } catch {}
        const all = Object.values(webviews.current).filter(Boolean) as Electron.WebviewTag[];
        for (const wv of all) {
          if (wv && wv.setZoomFactor) {
            try { wv.setZoomFactor(factor); } catch {}
          }
        }
      } else if (data.type === 'shortcuts:changed' && Array.isArray(data.shortcuts)) {
        try { setSettings((prev: any) => ({ ...(prev||{}), shortcuts: data.shortcuts })); } catch {}
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, []);

  return (
    <div className="app">
      <div className="toolbar drag">
  <button title={t('Back') || 'Back'} onClick={goBack} disabled={!canBack}>
          <span>←</span>
        </button>
  <button title={t('Forward') || 'Forward'} onClick={goForward} disabled={!canForward}>
          <span>→</span>
        </button>
  <button title={t('Refresh') || 'Refresh'} onClick={refresh}>
          <span>↻</span>
        </button>
  <button title={t('Home') || 'Home'} onClick={goHome}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M8 1.5L2 6v8a1 1 0 001 1h2.5v-4h3v4H11a1 1 0 001-1V6l-6-4.5z" fillRule="evenodd"/>
          </svg>
        </button>
  <button title={t('New Private Tab') || 'New Private Tab'} onClick={() => newPrivateTab('home')}>
          <span>🕶️</span>
        </button>
        <button title={t('Apps Panel') || 'Apps Panel'} onClick={() => setShowAppsPanel(v => !v)} className={showAppsPanel ? 'active' : ''}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <rect x="2" y="2" width="4" height="4" rx="1"/>
            <rect x="10" y="2" width="4" height="4" rx="1"/>
            <rect x="2" y="10" width="4" height="4" rx="1"/>
            <rect x="10" y="10" width="4" height="4" rx="1"/>
          </svg>
        </button>
        {(() => {
          const currentUrl = activeTab?.url || '';
      const isInternal = currentUrl.startsWith('kymera://') || currentUrl.startsWith('view-source:');
      const isBookmarked = !isInternal && !!bookmarks.find(b => b.url === currentUrl);
          return (
            <div className="address-wrap no-drag">
              {/* Lock icon showing current connection security */}
              {(() => {
                const url = activeTab?.url || '';
                const isExternal = url.startsWith('http');
                const isHttps = url.startsWith('https://');
                const isInternal = url.startsWith('kymera://') || url.startsWith('view-source:');
                if (!isExternal || isInternal) return null;
                return (
                  <button
                    className={`addr-lock ${isHttps ? 'secure' : 'insecure'}`}
                    title={isHttps ? (t('Connection is secure') || 'Connection is secure') : (t('Not secure') || 'Not secure')}
                    onClick={async (e) => {
                      e.stopPropagation();
                      setShowSslPopover((v) => !v);
                      try {
                        const t = activeTab?.url || '';
                        const info = await (window as any).kymera.getSslInfo?.(t);
                        setSslInfo(info);
                      } catch { setSslInfo(null); }
                    }}
                  >
                    <span aria-hidden>{isHttps ? '🔒' : '⚠️'}</span>
                  </button>
                );
              })()}
              <input
                className="address"
                placeholder={t('Search or enter address') || 'Search or enter address'}
                value={addressValue}
                onChange={(e) => setAddressValue((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    // Ctrl+Enter (or Cmd+Enter) -> expand bare word to www.<word>.com
                    const raw = addressValue.trim();
                    // Only if no scheme and no spaces
                    if (raw && !/^[a-zA-Z]+:\/\//.test(raw) && !/\s/.test(raw)) {
                      // If already has a dot, just prefix https if missing; else wrap with www. + .com
                      let host = raw;
                      if (!raw.includes('.')) host = `www.${raw}.com`;
                      else if (/^www\./i.test(raw) === false) host = raw; // leave as is
                      const finalUrl = /^https?:\/\//i.test(host) ? host : `https://${host}`;
                      navigate(finalUrl);
                      return;
                    }
                  }
                  if (e.key === 'Enter') navigate(addressValue);
                }}
              />
              {/* Bookmark star remains on the right */}
              <button
        className={`addr-btn ${isBookmarked ? 'bookmarked' : ''}`}
        title={isInternal ? (t('Open a page to add bookmark') || 'Open a page to add bookmark') : (isBookmarked ? (t('Remove bookmark') || 'Remove bookmark') : (t('Add bookmark') || 'Add bookmark'))}
        disabled={isInternal}
        onClick={toggleBookmarkForActive}
              >
        <span aria-hidden>{isBookmarked ? '★' : '☆'}</span>
              </button>
              {showSslPopover && (
                <div className="ssl-popover" onClick={(e) => e.stopPropagation()}>
                  <div className="ssl-row">
                    <strong>{sslInfo?.protocol || (t('Unknown protocol') || 'Unknown protocol')}</strong>
                    <span>{sslInfo?.cipher?.name ? `${sslInfo.cipher.name} (${sslInfo.cipher.version || ''})` : ''}</span>
                  </div>
                  {sslInfo?.certificate && (
                    <div className="ssl-cert">
                      <div><span className="label">{t('Subject') || 'Subject'}:</span> {sslInfo.certificate.subject?.CN || sslInfo.certificate.subject?.commonName || '—'}</div>
                      <div><span className="label">{t('Issuer') || 'Issuer'}:</span> {sslInfo.certificate.issuer?.CN || sslInfo.certificate.issuer?.commonName || '—'}</div>
                      <div><span className="label">{t('Valid from') || 'Valid from'}:</span> {sslInfo.certificate.valid_from}</div>
                      <div><span className="label">{t('Valid to') || 'Valid to'}:</span> {sslInfo.certificate.valid_to}</div>
                    </div>
                  )}
                  {!sslInfo && (
                    <div className="ssl-cert">{t('Could not retrieve certificate info.') || 'Could not retrieve certificate info.'}</div>
                  )}
                  <div className="ssl-actions">
                    <button onClick={() => setShowSslPopover(false)}>{t('Close') || 'Close'}</button>
                    <button onClick={() => {
                      try { const u = new URL(activeTab?.url || ''); window.open(`https://crt.sh/?q=${encodeURIComponent(u.hostname)}`, '_blank'); } catch {}
                    }}>{t('View on crt.sh') || 'View on crt.sh'}</button>
                  </div>
                </div>
              )}
            </div>
          );
        })()}
        <button
          title={bookmarks.length === 0 ? (t('No bookmarks yet') || 'No bookmarks yet') : (showBookmarksBar ? (t('Hide bookmarks bar') || 'Hide bookmarks bar') : (t('Show bookmarks bar') || 'Show bookmarks bar'))}
          disabled={bookmarks.length === 0}
          onClick={toggleBookmarksBar}
        >
          <span>🔖</span>
        </button>
        <button 
          title={`${t('Downloads') || 'Downloads'}${activeDownloadsCount > 0 ? ` (${activeDownloadsCount} ${t('active') || 'active'})` : ''}`} 
          onClick={() => newTab('kymera://downloads')}
          className={activeDownloadsCount > 0 ? 'has-badge' : ''}
        >
          <span>📥</span>
          {activeDownloadsCount > 0 && (
            <span className="download-badge">{activeDownloadsCount}</span>
          )}
        </button>
        <button title={t('History') || 'History'} onClick={() => newTab('kymera://history')}>
          <span>🕘</span>
        </button>
        {/* Picture-in-Picture toggle */}
        <button
          title={pipEnabled ? (pipActive ? (t('Exit Picture-in-Picture') || 'Exit Picture-in-Picture') : (t('Enter Picture-in-Picture') || 'Enter Picture-in-Picture')) : (t('Picture-in-Picture not available on this page') || 'Picture-in-Picture not available on this page')}
          onClick={() => {
            const wv = webviews.current[activeId];
            if (!wv) return;
            // Try direct toggle with a user gesture
            const code = `
              (async () => {
                try {
                  if (document.pictureInPictureElement) {
                    await document.exitPictureInPicture();
                  } else {
                    const vids = Array.from(document.querySelectorAll('video'));
                    const cand = vids.find(v => !v.disablePictureInPicture && v.readyState >= 2) || vids[0];
                    if (cand && cand.requestPictureInPicture) {
                      try { cand.removeAttribute('disablepictureinpicture'); } catch {}
                      await cand.requestPictureInPicture();
                    } else {
                      throw new Error('No video found');
                    }
                  }
                  window.postMessage({ __kymera: true, type: 'pip:state', enabled: !!document.pictureInPictureEnabled, active: !!document.pictureInPictureElement }, '*');
                } catch (e) {
                  window.postMessage({ __kymera: true, type: 'pip:error', message: String(e && e.message || e) }, '*');
                }
              })();
            `;
            try { (wv as any).executeJavaScript?.(code, true); } catch {}
          }}
          disabled={!pipEnabled}
          className={`pip-btn ${pipActive ? 'active' : ''}`}
        >
          <span>{pipActive ? '📺' : '🖼️'}</span>
        </button>
        {/* Theme dropdown between History and Settings */}
    <div className="theme-toggle no-drag">
          <button
      title={`${t('Theme') || 'Theme'}: ${settings?.theme ?? 'system'}`}
            aria-haspopup="menu"
            onClick={(e) => { e.stopPropagation(); setThemeMenuOpen(v => !v); }}
          >
            <span>🌓</span>
          </button>
          {themeMenuOpen && (
            <div className="theme-menu" role="menu" onClick={(e) => e.stopPropagation()}>
      <button 
                role="menuitem" 
        title={t('System theme') || 'System theme'}
                className={settings?.theme === 'system' ? 'active' : ''}
                onClick={async () => {
                  try {
                    const next = { ...(settings || {}), theme: 'system' };
                    setSettings(next);
                    await window.kymera.saveSettings({ theme: 'system' });
        document.documentElement.removeAttribute('data-theme');
                    setThemeMenuOpen(false);
                  } catch {}
                }}
              >
                <span className="theme-icon">🖥️</span>
              </button>
              <button 
                role="menuitem" 
        title={t('Light theme') || 'Light theme'}
                className={settings?.theme === 'light' ? 'active' : ''}
                onClick={async () => {
                  try {
                    const next = { ...(settings || {}), theme: 'light' };
                    setSettings(next);
                    await window.kymera.saveSettings({ theme: 'light' });
                    document.documentElement.setAttribute('data-theme', 'light');
                    setThemeMenuOpen(false);
                  } catch {}
                }}
              >
                <span className="theme-icon">☀️</span>
              </button>
              <button 
                role="menuitem" 
        title={t('Dark theme') || 'Dark theme'}
                className={settings?.theme === 'dark' ? 'active' : ''}
                onClick={async () => {
                  try {
                    const next = { ...(settings || {}), theme: 'dark' };
                    setSettings(next);
                    await window.kymera.saveSettings({ theme: 'dark' });
                    document.documentElement.setAttribute('data-theme', 'dark');
                    setThemeMenuOpen(false);
                  } catch {}
                }}
              >
                <span className="theme-icon">🌙</span>
              </button>
            </div>
          )}
        </div>
        {/* Zoom dropdown */}
        <div className="zoom-control no-drag">
          <button
      title={`${t('Zoom') || 'Zoom'}: ${zoomLevel}%`}
            aria-haspopup="menu"
            onClick={(e) => { e.stopPropagation(); setShowZoomMenu(v => !v); }}
            className="zoom-btn"
          >
            <span className="zoom-percentage">{zoomLevel}%</span>
          </button>
          {showZoomMenu && (
            <div className="zoom-menu" onClick={(e) => e.stopPropagation()}>
              <div className="zoom-controls">
                <button className="zoom-action" onClick={zoomOut} disabled={zoomLevel <= 25}>
                  <span>−</span>
                </button>
                <button className="zoom-reset" onClick={resetZoom}>
                  <span>{zoomLevel}%</span>
                </button>
                <button className="zoom-action" onClick={zoomIn} disabled={zoomLevel >= 500}>
                  <span>+</span>
                </button>
              </div>
              <div className="zoom-presets">
                {[25, 50, 75, 100, 125, 150, 200, 250, 300, 400, 500].map(level => (
                  <button
                    key={level}
                    className={`zoom-preset ${zoomLevel === level ? 'active' : ''}`}
                    onClick={() => handleZoomChange(level)}
                  >
                    {level}%
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <button title={t('Settings') || 'Settings'} className="settings-btn" onClick={() => newTab('kymera://settings')}>
          <span>⚙️</span>
        </button>
        {/* Update notification - only shown when update is available or downloaded */}
        {showUpdateNotification && (
          <div className="update-notification no-drag">
            <button
              className={`update-btn ${updateDownloaded ? 'downloaded' : 'available'}`}
              title={updateDownloaded ? (t('Restart to update') || 'Restart to update') : (t('Update available') || 'Update available')}
              onClick={async () => {
                if (updateDownloaded) {
                  try {
                    await (window as any).kymera.updates?.quitAndInstall?.();
                  } catch {}
                } else {
                  // Open Settings to Updates section
                  newTab('kymera://settings');
                }
              }}
            >
              <span className="update-icon">⬆️</span>
              <span className="update-text">
                {updateDownloaded ? (t('Restart') || 'Restart') : (t('Update') || 'Update')}
              </span>
            </button>
            <button
              className="update-dismiss"
              title={t('Dismiss notification') || 'Dismiss notification'}
              onClick={() => setShowUpdateNotification(false)}
            >
              <span>×</span>
            </button>
          </div>
        )}
        {/* Toasts (e.g., downloads) */}
        {toasts.length > 0 && (
          <div className="toasts no-drag" role="status" aria-live="polite">
            {toasts.map((n) => (
              <div key={n.id} className="toast">
                <div className="toast-title">{n.title}</div>
                {n.message ? <div className="toast-message">{n.message}</div> : null}
                <button className="toast-close" aria-label={t('Close') || 'Close'} onClick={() => setToasts((prev) => prev.filter((x) => x.id !== n.id))}>×</button>
              </div>
            ))}
          </div>
        )}
        <div className="window-controls no-drag">
          <button title={t('Minimize') || 'Minimize'} onClick={() => window.kymera.winMinimize?.()}>
            <span>—</span>
          </button>
          <button
            title={isMaximized ? (t('Restore Down') || 'Restore Down') : (t('Maximize') || 'Maximize')}
            onClick={async () => {
              try {
                const v = await window.kymera.winMaximizeOrRestore?.();
                if (typeof v === 'boolean') setIsMaximized(v);
              } catch {}
            }}
          >
            <span>{isMaximized ? '🗗' : '⬜'}</span>
          </button>
          <button title={t('Close') || 'Close'} className="close" onClick={() => window.kymera.winClose?.()}>
            <span>✕</span>
          </button>
        </div>
      </div>
  {showBookmarksBar && bookmarks.length > 0 && (
        <div className="bookmarks-bar">
          <div className="bookmarks-scroller">
            {bookmarks.map(b => (
              <div key={b.id} className="bookmark-item" title={b.url}>
                <button className="bookmark" onClick={() => openBookmark(b)}>{b.title}</button>
                <button className="remove" title="Remove bookmark" onClick={() => removeBookmark(b.url)}>×</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <TabsStrip
        tabs={tabs}
        activeId={activeId}
        onActivate={setActiveId}
        onCloseTab={closeTab}
        onNewTab={() => newTab('home')}
        groups={groups}
        setGroups={setGroups}
        onAssignGroup={(tabId, groupId) => setTabs(prev => prev.map(t => t.id === tabId ? { ...t, groupId } : t))}
        onRemoveFromGroup={(tabId) => setTabs(prev => prev.map(t => t.id === tabId ? { ...t, groupId: undefined } : t))}
      />
      <div className="content">
        {!activeTab ? null : activeTab.url === 'kymera://home' ? (
          <StartPage onSearch={(q) => navigate(q)} onOpen={(u) => navigate(u)} shortcuts={settings?.shortcuts}
          />
        ) : activeTab.url === 'kymera://history' ? (
          <HistoryPage
            items={historyItems}
            enabled={historyEnabled}
            onOpen={(u) => navigate(u)}
            onClear={(range) => {
              const now = Date.now();
              let cutoff = 0;
              if (range === '7') cutoff = now - 7 * 24 * 60 * 60 * 1000;
              else if (range === '30') cutoff = now - 30 * 24 * 60 * 60 * 1000;
              const next = range === 'all' ? [] : historyItems.filter(h => h.ts < cutoff);
              setHistoryItems(next);
              window.kymera.saveHistory?.(next).catch(() => {});
            }}
          />
        ) : activeTab.url === 'kymera://settings' ? (
          <SettingsPage 
            onSaved={(s: any) => { setSettings(s); setSearchEngine(s.searchEngine); setHistoryEnabled(s.historyEnabled !== false); if ((s.theme || 'system') === 'system') document.documentElement.removeAttribute('data-theme'); else document.documentElement.setAttribute('data-theme', s.theme); }}
            web3Status={{ connected: walletConnected, accounts: walletAccounts, chainId: walletChainId }}
            onConnectWallet={connectWallet}
            onDisconnectWallet={disconnectWallet}
          />
        ) : activeTab.url === 'kymera://downloads' ? (
          <DownloadsPage />
        ) : activeTab.url === 'kymera://notifications' ? (
          <NotificationsPage
            items={toasts}
            onTest={() => {
              try { (window as any).kymera.notifications.show('Test Notification', { body: 'This is a test.' }); } catch {}
            }}
          />
        ) : (activeTab.url || '').startsWith('kymera://pdf') ? (
          (() => {
            try {
              const u = new URL(activeTab.url);
              const src = u.searchParams.get('src') || '';
              const PdfViewer = require('./PdfViewer').default;
              return <PdfViewer src={src} preload={webviewPreload} tabId={activeTab.id} isPrivate={!!activeTab.private} />
            } catch { return null; }
          })()
        ) : activeTab.url.startsWith('view-source:') ? (
          <webview
            key={activeTab.id}
            src={activeTab.url}
            preload={webviewPreload}
            ref={(el) => {
              const wv = el as unknown as Electron.WebviewTag | null;
              if (!wv) {
                webviews.current[activeTab.id] = null;
                return;
              }
              webviews.current[activeTab.id] = wv;
            }}
          />
        ) : (
          <webview
            key={activeTab.id}
            src={activeTab.url}
            preload={webviewPreload}
            partition={activeTab.private ? `kymera-private-${activeTab.id}` : undefined}
            ref={(el) => {
              const wv = el as unknown as Electron.WebviewTag | null;
              if (!wv) {
                // Clear stale ref when webview unmounts (e.g., switching to internal pages)
                webviews.current[activeTab.id] = null;
                return;
              }
              webviews.current[activeTab.id] = wv;
              const anyWv = wv as any;
              // Apply zoom from settings
              if (settings?.zoom && wv.setZoomFactor) {
                try { wv.setZoomFactor(settings.zoom); } catch {}
              }
              if (!anyWv.__kymeraListenersAttached) {
                anyWv.__kymeraListenersAttached = true;
                const updateNav = () => {
                  try {
                    setCanBack(!!wv.canGoBack() || !!activeTab?.backFallbackUrl);
                    setCanForward(!!wv.canGoForward() || !!activeTab?.forwardFallbackUrl);
                  } catch {}
                };
                wv.addEventListener('dom-ready', updateNav);
                // When vault is unlocked, request autofill on load (preload also requests)
                wv.addEventListener('dom-ready', async () => {
                  try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify({ __kymera: true, type: 'pip:query' })}, '*')`); } catch {}
                  try {
                    const st = await (window as any).kymera.vault.status();
                    setVaultStatus(st);
                    if (!st.unlocked) return;
                    const url = (wv as any).getURL?.() ?? '';
                    const u = new URL(url);
                    const origin = `${u.protocol}//${u.host}`;
                    const list = await (window as any).kymera.vault.getForOrigin(origin);
                    if (Array.isArray(list) && list.length === 1) {
                      const payload = { __kymera: true, type: 'vault:autofill', entry: { username: list[0].username, password: list[0].password } };
                      (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify(payload)}, '*')`);
                    }
                  } catch { /* noop */ }
                  
                  // Apply theme propagation when page loads
                  try {
                    const currentTheme = settings?.theme || 'system';
                    propagateThemeToWebview(wv, currentTheme);
                  } catch { /* noop */ }
                });
                wv.addEventListener('page-title-updated', (ev: any) => {
                  let pageUrl = '';
                  try { pageUrl = (wv as any).getURL?.() ?? ''; } catch {}
                  const id = (webviews.current[activeId] === wv) ? activeId : activeTab.id;
                  // Always enforce a simple label for view-source tabs
                  if (typeof pageUrl === 'string' && pageUrl.startsWith('view-source:')) {
                    setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title: 'Page Source' } : t)));
                    return;
                  }
                  const cleaned = sanitizeTitle((ev as any)?.title ?? '', pageUrl);
                  setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, title: cleaned } : t)));
                  // Patch the most recent history entry title if it matches current URL
                  setHistoryItems((prev) => {
                    if (!prev.length) return prev;
                    if (!isRecordableUrl(pageUrl)) return prev;
                    const copy = [...prev];
                    if (copy[0].url === pageUrl) copy[0] = { ...copy[0], title: cleaned };
                    return copy;
                  });
                });
                wv.addEventListener('did-navigate', () => {
                  try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify({ __kymera: true, type: 'pip:query' })}, '*')`); } catch {}
                  const url = (wv as any).getURL?.() ?? '';
                  if (url) {
                    // Route PDFs to internal viewer
                    if (isPdfUrl(url)) {
                      const id = (webviews.current[activeId] === wv) ? activeId : activeTab.id;
                      setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, url: `kymera://pdf?src=${encodeURIComponent(url)}` } : t)));
                      return;
                    }
                    const id = (webviews.current[activeId] === wv) ? activeId : activeTab.id;
          setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, url } : t)));
                    setAddressValue(url);
                    // Record in history
                    if (!activeTab?.private) recordHistory(url);
                  }
                  updateNav();
                });
                wv.addEventListener('did-navigate-in-page', () => {
                  try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify({ __kymera: true, type: 'pip:query' })}, '*')`); } catch {}
                  const url = (wv as any).getURL?.() ?? '';
                  if (url) {
                    if (isPdfUrl(url)) {
                      const id = (webviews.current[activeId] === wv) ? activeId : activeTab.id;
                      setTabs((prev) => prev.map((t) => (t.id === id ? { ...t, url: `kymera://pdf?src=${encodeURIComponent(url)}` } : t)));
                      return;
                    }
                    setAddressValue(url);
                    // Also record in-page navigation (e.g., hash changes)
                    if (!activeTab?.private) recordHistory(url);
                  }
                  updateNav();
                });
                // Handle certificate errors via 'certificate-error' is main-level; show interstitial by detecting failures
                wv.addEventListener('did-fail-load', (ev: any) => {
                  const ec = ev?.errorCode ?? 0;
                  // -202 ERR_CERT_AUTHORITY_INVALID, -200 ERR_CERT_COMMON_NAME_INVALID, -201 ERR_CERT_DATE_INVALID etc.
                  if (typeof ec === 'number' && ec <= -200 && ec >= -299) {
                    try {
                      const failedUrl = (wv as any).getURL?.() ?? '';
                      (wv as any).executeJavaScript?.(`document.documentElement.innerHTML = \`
                        <style>
                          body{font-family:system-ui,Segoe UI,Roboto,sans-serif;background:#fffbfb;color:#111;margin:0;display:flex;align-items:center;justify-content:center;height:100vh}
                          .card{max-width:720px;background:#fff;border:1px solid #f1d5d5;border-radius:16px;padding:24px;box-shadow:0 6px 24px rgba(0,0,0,.08)}
                          h1{margin:0 0 8px;font-size:20px}
                          p{margin:6px 0 0 0;color:#444}
                          .actions{margin-top:16px;display:flex;gap:8px}
                          button{padding:10px 14px;border-radius:10px;border:1px solid #ddd;background:#fafafa;cursor:pointer}
                          button.primary{background:#6750A4;color:#fff;border-color:#6750A4}
                        </style>
                        <div class='card'>
                          <h1>Connection not private</h1>
                          <p>TLS certificate error while trying to reach: ${failedUrl.replace(/`/g,'')}</p>
                          <div class='actions'>
                            <button onclick="history.back()">Go back</button>
                            <button class='primary' id='proceed'>Proceed (unsafe)</button>
                          </div>
                        </div>
                      \``);
                      (wv as any).executeJavaScript?.(`(function(){
                        const btn = document.getElementById('proceed');
                        if(btn){ btn.addEventListener('click',()=>{ window.postMessage({__kymera:true,type:'tls:bypass', url: '${failedUrl.replace(/'/g,"\'")}'},'*'); }); }
                      })()`);
                    } catch {}
                  }
                });
              }
            }}
          />
        )}
      </div>
      {/* Vault save prompt overlay */}
      {showNotificationPrompt && (
        <div className="vault-prompt no-drag" onClick={() => setShowNotificationPrompt(null)}>
          <div className="vault-card" onClick={(e) => e.stopPropagation()}>
            <div className="vault-title">Allow notifications?</div>
            <div className="vault-sub">{showNotificationPrompt.origin}</div>
            <div className="vault-list notification-origin-prompt">
              {showNotificationPrompt.pending.map((p, i) => (
                <div key={i} className="vault-row notification-origin-item">
                  <strong>{p.title}</strong> {p.options?.body ? <span className="notification-origin-body">- {p.options.body}</span> : null}
                </div>
              ))}
            </div>
            <div className="vault-actions">
              <button className="setting-button secondary" onClick={async () => {
                const origin = showNotificationPrompt.origin;
                const next: Record<string,'granted'|'denied'> = { ...originPermissions, [origin]: 'denied' };
                setOriginPermissions(next as any);
                try { await (window as any).kymera.saveSettings({ notificationsOrigins: next }); } catch {}
                setShowNotificationPrompt(null);
              }}>Deny</button>
              <button className="setting-button primary" onClick={async () => {
                const origin = showNotificationPrompt.origin;
                const next: Record<string,'granted'|'denied'> = { ...originPermissions, [origin]: 'granted' };
                setOriginPermissions(next as any);
                try { await (window as any).kymera.saveSettings({ notificationsOrigins: next }); } catch {}
                showNotificationPrompt.pending.forEach(p => { try { (window as any).kymera.notifications.show(p.title, { ...(p.options||{}), origin }); } catch {} });
                setShowNotificationPrompt(null);
                try { const h = await (window as any).kymera.notifications.history(); setNotificationHistory(h); } catch {}
              }}>Allow</button>
            </div>
          </div>
        </div>
      )}
      {showGeoPrompt && (
        <div className="vault-prompt no-drag" onClick={() => setShowGeoPrompt(null)}>
          <div className="vault-card" onClick={(e) => e.stopPropagation()}>
            <div className="vault-title">Allow location access?</div>
            <div className="vault-sub">{showGeoPrompt}</div>
            <div className="vault-actions">
              <button className="setting-button secondary" onClick={async () => {
                const origin = showGeoPrompt;
                const next: Record<string,'granted'|'denied'> = { ...originGeoPermissions, [origin]: 'denied' };
                setOriginGeoPermissions(next as any);
                try { await (window as any).kymera.saveSettings({ locationOrigins: next }); } catch {}
                try { window.postMessage({ __kymera: true, type: 'geo:decision', allow: false, origin }, '*'); } catch {}
                setShowGeoPrompt(null);
              }}>Deny</button>
              <button className="setting-button primary" onClick={async () => {
                const origin = showGeoPrompt;
                const next: Record<string,'granted'|'denied'> = { ...originGeoPermissions, [origin]: 'granted' };
                setOriginGeoPermissions(next as any);
                try { await (window as any).kymera.saveSettings({ locationOrigins: next }); } catch {}
                try { window.postMessage({ __kymera: true, type: 'geo:decision', allow: true, origin }, '*'); } catch {}
                setShowGeoPrompt(null);
                // Optional auto-retry hook placeholder (page can queue calls)
              }}>Allow</button>
            </div>
          </div>
        </div>
      )}
      {popupPrompt && (
        <div className="vault-prompt no-drag" onClick={() => setPopupPrompt(null)}>
          <div className="vault-card popup-card" onClick={(e) => e.stopPropagation()}>
            <div className="vault-title">Allow pop-up?</div>
            <div className="vault-sub popup-url">{popupPrompt.url}</div>
            <div className="popup-remember-row">
              <label className="popup-remember-label">
                <input type="checkbox" id="popup-remember" defaultChecked /> Remember this decision
              </label>
            </div>
            <div className="vault-actions">
              <button className="setting-button secondary" onClick={() => {
                try {
                  const remember = (document.getElementById('popup-remember') as HTMLInputElement)?.checked;
                  window.postMessage({ __kymera: true, type: 'popup:decision', allow: false, remember, origin: popupPrompt.origin }, '*');
                } catch {}
                setPopupPrompt(null);
              }}>Block</button>
              <button className="setting-button primary" onClick={() => {
                try {
                  const remember = (document.getElementById('popup-remember') as HTMLInputElement)?.checked;
                  window.postMessage({ __kymera: true, type: 'popup:decision', allow: true, remember, origin: popupPrompt.origin }, '*');
                } catch {}
                setPopupPrompt(null);
              }}>Allow</button>
            </div>
          </div>
        </div>
      )}
      {/* Bluetooth device chooser */}
      {btSelect && (
        <div className="vault-prompt no-drag" onClick={() => { setBtSelect(null); try { (window as any).kymera?.bluetooth?.cancelSelect?.(); } catch {} }}>
          <div className="bluetooth-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-icon">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M12 3L16.5 7.5L13.5 10.5L16.5 13.5L12 18V21L8 17L11 14L8 11L12 7.5V3Z" fill="currentColor"/>
                  <path d="M7 8L17 18M17 8L7 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </div>
              <div className="modal-title-area">
                <h3>{t('Select Bluetooth device') || 'Select Bluetooth device'}</h3>
                <p>{t('Choose a device to connect to') || 'Choose a device to connect to'}</p>
              </div>
            </div>
            <div className="device-list">
              {(btSelect.devices || []).map((d) => (
                <button 
                  key={d.deviceId} 
                  className="device-option" 
                  onClick={() => { try { (window as any).kymera?.bluetooth?.chooseDevice?.(d.deviceId); } catch {} setBtSelect(null); }}
                >
                  <div className="device-icon">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M12 2L16 6L13 9L16 12L12 16V22L8 18L11 15L8 12L12 8V2Z" fill="currentColor"/>
                      <path d="M8 8L16 16M16 8L8 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                    </svg>
                  </div>
                  <div className="device-info">
                    <span className="device-name">{d.deviceName || (t('Unknown Device') || 'Unknown Device')}</span>
                    <span className="device-id">{d.deviceId}</span>
                  </div>
                  <div className="device-arrow">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                      <path d="M9 18L15 12L9 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                  </div>
                </button>
              ))}
              {(btSelect.devices || []).length === 0 && (
                <div className="no-devices">
                  <svg width="48" height="48" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
                    <path d="M8 12H16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                  </svg>
                  <p>{t('No devices found') || 'No devices found'}</p>
                  <span>{t('Make sure your Bluetooth device is discoverable') || 'Make sure your Bluetooth device is discoverable'}</span>
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button className="modal-button secondary" onClick={() => { setBtSelect(null); try { (window as any).kymera?.bluetooth?.cancelSelect?.(); } catch {} }}>
                {t('Cancel') || 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bluetooth pairing prompt */}
      {btPair && (
        <div className="vault-prompt no-drag" onClick={() => setBtPair(null)}>
          <div className="bluetooth-modal pairing" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-icon pairing">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path d="M12 1L3 5V11C3 16.55 6.84 21.74 12 23C17.16 21.74 21 16.55 21 11V5L12 1Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                  <path d="M9 12L11 14L15 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              </div>
              <div className="modal-title-area">
                <h3>{t('Bluetooth pairing request') || 'Bluetooth pairing request'}</h3>
                <p>{String(btPair?.device?.deviceName || 'Unknown Device')}</p>
              </div>
            </div>
            <div className="pairing-content">
              {btPair?.pairingKind === 'confirm-pin' && (
                <div className="pin-display">
                  <label>{t('Confirm this PIN matches on both devices:') || 'Confirm this PIN matches on both devices:'}</label>
                  <div className="pin-code">{String(btPair?.pin || '')}</div>
                </div>
              )}
              {btPair?.pairingKind === 'provide-pin' && (
                <PairPinForm onSubmit={(pin) => { try { (window as any).kymera?.bluetooth?.respondPairing?.({ confirmed: true, pin }); } catch {} setBtPair(null); }} onCancel={() => { try { (window as any).kymera?.bluetooth?.respondPairing?.({ confirmed: false }); } catch {} setBtPair(null); }} />
              )}
              {(!btPair?.pairingKind || btPair?.pairingKind === 'confirm-only') && (
                <div className="pairing-message">
                  <p>{t('Confirm the pairing request on both devices') || 'Confirm the pairing request on both devices'}</p>
                </div>
              )}
            </div>
            {(!btPair?.pairingKind || btPair?.pairingKind === 'confirm-only' || btPair?.pairingKind === 'confirm-pin') && (
              <div className="modal-actions">
                <button className="modal-button secondary" onClick={() => { try { (window as any).kymera?.bluetooth?.respondPairing?.({ confirmed: false }); } catch {} setBtPair(null); }}>
                  {t('Decline') || 'Decline'}
                </button>
                <button className="modal-button primary" onClick={() => { try { (window as any).kymera?.bluetooth?.respondPairing?.({ confirmed: true }); } catch {} setBtPair(null); }}>
                  {t('Confirm') || 'Confirm'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
  {vaultSavePrompt && (
        <div className="vault-prompt no-drag" onClick={() => setVaultSavePrompt(null)}>
          <div className="vault-card" onClick={(e) => e.stopPropagation()}>
            <div className="vault-title">Save password?</div>
            <div className="vault-sub">{vaultSavePrompt.origin}</div>
    <div className="vault-row"><label htmlFor="vault-username">Username</label><input id="vault-username" placeholder="your@email.com" value={vaultSavePrompt.username} onChange={e => setVaultSavePrompt({ ...vaultSavePrompt, username: (e.target as HTMLInputElement).value })} /></div>
    <div className="vault-row"><label htmlFor="vault-password">Password</label><input id="vault-password" placeholder="••••••••" type="password" value={vaultSavePrompt.password} onChange={e => setVaultSavePrompt({ ...vaultSavePrompt, password: (e.target as HTMLInputElement).value })} /></div>
            <div className="vault-actions">
              <button className="setting-button secondary" onClick={() => setVaultSavePrompt(null)}>Not now</button>
              <button className="setting-button primary" onClick={async () => {
                try {
                  let st = await (window as any).kymera.vault.status();
                  if (!st.exists) {
                    const master = window.prompt('Create a master password');
                    if (!master) return;
                    await (window as any).kymera.vault.create(master);
                    await (window as any).kymera.vault.unlock(master);
                    st = await (window as any).kymera.vault.status();
                  }
                  if (!st.unlocked) {
                    const master = window.prompt('Enter master password');
                    if (!master) return;
                    await (window as any).kymera.vault.unlock(master);
                  }
                  await (window as any).kymera.vault.addOrUpdate({ origin: vaultSavePrompt.origin, username: vaultSavePrompt.username, password: vaultSavePrompt.password });
                  setVaultSavePrompt(null);
                } catch (e) {
                  alert('Could not save: ' + ((e as any)?.message || e));
                }
              }}>Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Vault autofill chooser */}
      {vaultAutofillChoices && (
        <div className="vault-prompt no-drag" onClick={() => setVaultAutofillChoices(null)}>
          <div className="vault-card" onClick={(e) => e.stopPropagation()}>
            <div className="vault-title">Choose account</div>
            <div className="vault-sub">{vaultAutofillChoices.origin}</div>
            <div className="vault-chooser">
              {vaultAutofillChoices.entries.map((e, idx) => (
                <button key={idx} className="vault-choice" onClick={() => {
                  const wv = webviews.current[activeId];
                  if (wv) {
                    const payload = { __kymera: true, type: 'vault:autofill', entry: { username: e.username, password: e.password } };
                    try { (wv as any).executeJavaScript?.(`window.postMessage(${JSON.stringify(payload)}, '*')`); } catch {}
                  }
                  setVaultAutofillChoices(null);
                }}>
                  <span className="mono">{e.username}</span>
                </button>
              ))}
            </div>
            <div className="vault-actions">
              <button className="setting-button secondary" onClick={() => setVaultAutofillChoices(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Apps Panel */}
      {showAppsPanel && (
  <div className="apps-panel no-drag">
          <div className="apps-panel-header apps-panel-drag-handle" onMouseDown={beginAppsDrag}>
            <h3>{t('Quick Apps') || 'Quick Apps'}</h3>
            <button className="close-panel" onClick={() => setShowAppsPanel(false)} title={t('Close Apps Panel') || 'Close Apps Panel'}>
              <span>×</span>
            </button>
          </div>
          <div className="apps-grid">
            <button className="app-item" onClick={() => navigate('https://mail.google.com')} title={t('Gmail') || 'Gmail'}>
              <div className="app-icon">📧</div>
              <span className="app-name">{t('Gmail') || 'Gmail'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://web.whatsapp.com')} title={t('WhatsApp') || 'WhatsApp'}>
              <div className="app-icon">💬</div>
              <span className="app-name">{t('WhatsApp') || 'WhatsApp'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://teams.microsoft.com')} title={t('Teams') || 'Teams'}>
              <div className="app-icon">🎯</div>
              <span className="app-name">{t('Teams') || 'Teams'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://chat.openai.com')} title={t('ChatGPT') || 'ChatGPT'}>
              <div className="app-icon">🤖</div>
              <span className="app-name">{t('ChatGPT') || 'ChatGPT'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://claude.ai')} title={t('Claude') || 'Claude'}>
              <div className="app-icon">🧠</div>
              <span className="app-name">{t('Claude') || 'Claude'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://grok.com')} title={t('Grok') || 'Grok'}>
              <div className="app-icon">🚀</div>
              <span className="app-name">{t('Grok') || 'Grok'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://chat.deepseek.com')} title={t('DeepSeek') || 'DeepSeek'}>
              <div className="app-icon">🧬</div>
              <span className="app-name">{t('DeepSeek') || 'DeepSeek'}</span>
            </button>
            <button className="app-item" onClick={() => navigate('https://qwen.ai')} title={t('Qwen') || 'Qwen'}>
              <div className="app-icon">🌐</div>
              <span className="app-name">{t('Qwen') || 'Qwen'}</span>
            </button>
          </div>
        </div>
      )}

      {/* Status bar at bottom */}
      <div className="status-bar no-drag" role="status" aria-live="polite">
        <div className="status-wallet">
          <span className={`status-dot ${walletConnected ? 'on' : 'off'}`} aria-hidden>●</span>
      {walletConnected ? (
            <>
        <span className="status-label">{t('Wallet') || 'Wallet'}</span>
              <span className="status-value">{preferredWallet ? preferredWallet : 'WalletConnect'}</span>
              {shortAddr && <span className="status-account">{shortAddr}</span>}
        {walletChainId != null && <span className="status-chain">{(t('Chain') || 'chain')} {walletChainId}</span>}
        <button className="status-btn" title={t('Disconnect') || 'Disconnect'} onClick={() => disconnectWallet()}>{t('Disconnect') || 'Disconnect'}</button>
            </>
          ) : (
            <>
        <span className="status-label">{t('Wallet') || 'Wallet'}</span>
        <span className="status-muted">{t('Disconnected') || 'Not connected'}</span>
        <button className="status-btn" title={t('Connect Wallet') || 'Connect wallet'} onClick={() => connectWallet(preferredWallet || undefined)}>{t('Connect Wallet') || 'Connect'}</button>
            </>
          )}
        </div>
        <div className="status-spacer" />
        {/* Site permissions live indicators */}
        <div className="status-perms" title={t('Site capability activity') || 'Site capability activity'}>
          {geoActive && <span className={`perm-chip active pulse`}>📍 {t('Location') || 'Location'}</span>}
          {camActive && <span className={`perm-chip active pulse`}>📷 {t('Camera') || 'Camera'}</span>}
          {micActive && <span className={`perm-chip active pulse`}>🎤 {t('Microphone') || 'Microphone'}</span>}
          {spkActive && <span className={`perm-chip active pulse`}>🔊 {t('Speakers') || 'Speakers'}</span>}
          {btActive && <span className={`perm-chip active pulse`}>🟦 {t('Bluetooth') || 'Bluetooth'}</span>}
          {blockedPopups.length > 0 && (
            <span 
              className="perm-chip" 
              onClick={() => {
                const latest = blockedPopups[blockedPopups.length-1];
                if (latest) setPopupPrompt(latest);
              }} 
              title={`${blockedPopups.length} blocked popup${blockedPopups.length === 1 ? '' : 's'}\n\nLatest: ${blockedPopups[blockedPopups.length-1]?.url || ''}`}
            >
              🚫 {blockedPopups.length}
            </span>
          )}
        </div>
        <div className="status-spacer" />
        <button className="status-link" title={t('Open Web3 settings') || 'Open Web3 settings'} onClick={() => newTab('kymera://settings')}>{t('Web3 Settings') || 'Web3 Settings'}</button>
      </div>
    </div>
  );
};

const PairPinForm: React.FC<{ onSubmit: (pin: string) => void; onCancel: () => void }> = ({ onSubmit, onCancel }) => {
  const [pin, setPin] = useState('');
  return (
    <div>
      <div className="vault-row">
        <label htmlFor="pair-pin">PIN</label>
        <input id="pair-pin" placeholder="Enter PIN" value={pin} onChange={(e) => setPin((e.target as HTMLInputElement).value)} />
      </div>
      <div className="vault-actions">
        <button className="setting-button secondary" onClick={onCancel}>Cancel</button>
        <button className="setting-button primary" onClick={() => onSubmit(pin)} disabled={!pin}>Submit</button>
      </div>
    </div>
  );
};

type TabsStripProps = {
  tabs: Tab[];
  activeId: string;
  onActivate: (id: string) => void;
  onCloseTab: (id: string) => void;
  onNewTab: () => void;
  groups: TabGroup[];
  setGroups: React.Dispatch<React.SetStateAction<TabGroup[]>>;
  onAssignGroup: (tabId: string, groupId?: string) => void;
  onRemoveFromGroup: (tabId: string) => void;
};

const TabsStrip: React.FC<TabsStripProps> = ({ tabs, activeId, onActivate, onCloseTab, onNewTab, groups, setGroups, onAssignGroup, onRemoveFromGroup }) => {
  const [menu, setMenu] = useState<{ tabId: string; x: number; y: number } | null>(null);
  const [groupMenu, setGroupMenu] = useState<{ groupId: string; x: number; y: number } | null>(null);
  const [renamingGroup, setRenamingGroup] = useState<string | null>(null);
  const [draggedTab, setDraggedTab] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ type: 'group' | 'ungroup'; id?: string } | null>(null);

  useEffect(() => {
    const onGlobal = () => { setMenu(null); setGroupMenu(null); };
    window.addEventListener('click', onGlobal);
    return () => { window.removeEventListener('click', onGlobal); };
  }, []);

  // Update CSS vars to position context menu at cursor
  useEffect(() => {
    const root = document.documentElement;
    if (menu) {
      root.style.setProperty('--ctx-x', `${menu.x}px`);
      root.style.setProperty('--ctx-y', `${menu.y}px`);
    } else if (groupMenu) {
      root.style.setProperty('--ctx-x', `${groupMenu.x}px`);
      root.style.setProperty('--ctx-y', `${groupMenu.y}px`);
    }
  }, [menu, groupMenu]);

  function createGroupFor(tabId: string) {
    const id = Math.random().toString(36).slice(2);
    const idx = groups.length % 8;
    const g: TabGroup = { id, title: 'Group', colorKey: idx };
    setGroups(prev => [...prev, g]);
    onAssignGroup(tabId, id);
    setRenamingGroup(id);
  }

  function deleteGroup(groupId: string) {
    // Ungroup tabs, then remove group
    tabs.filter(t => t.groupId === groupId).forEach(t => onAssignGroup(t.id, undefined));
    setGroups(prev => prev.filter(g => g.id !== groupId));
  }

  function closeGroup(groupId: string) {
    const ids = tabs.filter(t => t.groupId === groupId).map(t => t.id);
    ids.forEach(onCloseTab);
    setGroups(prev => prev.filter(g => g.id !== groupId));
  }

  function toggleCollapse(groupId: string) {
    setGroups(prev => prev.map(g => g.id === groupId ? { ...g, collapsed: !g.collapsed } : g));
  }

  function setGroupColor(groupId: string, colorKey: number) {
    setGroups(prev => prev.map(g => g.id === groupId ? { ...g, colorKey } : g));
  }

  // Build grouped structure: order tabs by their current array order, but split by group
  const orderedGroups = groups.slice();
  const ungrouped: Tab[] = [];
  const groupTabs: Record<string, Tab[]> = {};
  for (const t of tabs) {
    if (!t.groupId) { ungrouped.push(t); continue; }
    if (!groupTabs[t.groupId]) groupTabs[t.groupId] = [];
    groupTabs[t.groupId].push(t);
  }

  // Helper: render a single tab chip
  const renderTab = (t: Tab) => {
    const g = t.groupId ? groups.find(x => x.id === t.groupId) : undefined;
    const colorClass = g ? `color-${(g.colorKey % 8) + 1}` : '';
    const isDragging = draggedTab === t.id;
    const isDropTarget = dropTarget?.type === 'group' && dropTarget.id !== t.groupId;
    
    return (
    <div
      key={t.id}
      className={`tab ${t.id === activeId ? 'active' : ''} ${t.groupId ? 'in-group' : ''} ${colorClass} ${isDragging ? 'dragging' : ''} ${isDropTarget ? 'drop-target' : ''}`}
      onClick={() => !isDragging && onActivate(t.id)}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ tabId: t.id, x: e.clientX, y: e.clientY }); }}
      draggable
      onDragStart={(e) => {
        setDraggedTab(t.id);
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/tab-id', t.id);
      }}
      onDragEnd={() => {
        setDraggedTab(null);
        setDropTarget(null);
      }}
      onDragOver={(e) => {
        if (draggedTab && draggedTab !== t.id) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        const droppedTabId = e.dataTransfer.getData('text/tab-id');
        if (droppedTabId && droppedTabId !== t.id) {
          // Move dragged tab to same group as this tab (or ungroup if this tab is ungrouped)
          if (t.groupId) {
            onAssignGroup(droppedTabId, t.groupId);
          } else {
            onRemoveFromGroup(droppedTabId);
          }
        }
        setDraggedTab(null);
        setDropTarget(null);
      }}
    >
      <span className="tab-title">{t.private ? '🕶️ ' : ''}{t.title}</span>
      <button className="close" onClick={(e) => { e.stopPropagation(); onCloseTab(t.id); }}>×</button>
    </div>
    );
  };  return (
    <div className="tabs">
      {/* Ungrouped tabs in order */}
      <div 
        className={`ungrouped-zone ${dropTarget?.type === 'ungroup' ? 'drop-target' : ''}`}
        onDragOver={(e) => {
          if (draggedTab) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDropTarget({ type: 'ungroup' });
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) {
            setDropTarget(null);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          const droppedTabId = e.dataTransfer.getData('text/tab-id');
          if (droppedTabId) {
            onRemoveFromGroup(droppedTabId);
          }
          setDropTarget(null);
        }}
      >
        {ungrouped.map(renderTab)}
        {draggedTab && ungrouped.length === 0 && dropTarget?.type === 'ungroup' && (
          <div className="drop-placeholder">Drop here to ungroup</div>
        )}
      </div>

      {/* Render groups in saved order */}
      {orderedGroups.map(g => {
        const members = (groupTabs[g.id] || []).filter(Boolean);
        if (members.length === 0) return null;
        const colorClass = `color-${(g.colorKey % 8) + 1}`;
        const isGroupDropTarget = dropTarget?.type === 'group' && dropTarget.id === g.id;
        
        return (
          <div 
            key={g.id} 
            className={`tab-group ${g.collapsed ? 'collapsed' : ''} ${colorClass} ${isGroupDropTarget ? 'drop-target' : ''}`}
            onDragOver={(e) => {
              if (draggedTab) {
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                setDropTarget({ type: 'group', id: g.id });
              }
            }}
            onDragLeave={(e) => {
              // Only clear if we're leaving the group entirely
              if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                setDropTarget(null);
              }
            }}
            onDrop={(e) => {
              e.preventDefault();
              const droppedTabId = e.dataTransfer.getData('text/tab-id');
              if (droppedTabId) {
                onAssignGroup(droppedTabId, g.id);
              }
              setDropTarget(null);
            }}
          >
            <div
              className="tab-group-header"
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setGroupMenu({ groupId: g.id, x: e.clientX, y: e.clientY }); }}
            >
              <button className="tab-group-toggle" title={g.collapsed ? 'Expand group' : 'Collapse group'} onClick={() => toggleCollapse(g.id)}>
                {g.collapsed ? '▸' : '▾'}
              </button>
              {renamingGroup === g.id ? (
                <input
                  className="tab-group-title-input"
                  defaultValue={g.title}
                  autoFocus
                  aria-label="Rename group"
                  title="Rename group"
                  placeholder="Group name"
                  onBlur={(e) => { setGroups(prev => prev.map(x => x.id === g.id ? { ...x, title: e.target.value || 'Group' } : x)); setRenamingGroup(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                />
              ) : (
                <span className="tab-group-title" onDoubleClick={() => setRenamingGroup(g.id)}>{g.title}</span>
              )}
            </div>
            {!g.collapsed && (
              <div className="tab-group-tabs">
                {members.map(renderTab)}
              </div>
            )}
          </div>
        );
      })}

      {/* Add tab */}
      <button className="tab add-tab" title="New Tab" onClick={onNewTab} aria-label="Add new tab">
        <span>+</span>
      </button>

      {/* Tab context menu */}
      {/* Render menu anchored under the active tab */}
      {menu && (
        <div className="ctx-menu" onClick={(e) => e.stopPropagation()}>
          <button onClick={() => { createGroupFor(menu.tabId); setMenu(null); }}>New group</button>
          {groups.length > 0 && (
            <div className="ctx-sub">
              <div className="ctx-sub-title">Add to group</div>
              {groups.map(g => (
                <button key={g.id} onClick={() => { onAssignGroup(menu.tabId, g.id); setMenu(null); }}>
                  <span className={`color-dot color-${(g.colorKey % 8) + 1}`}></span>
                  {g.title}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => { onRemoveFromGroup(menu.tabId); setMenu(null); }}>Remove from group</button>
          <hr />
          <button onClick={() => { onCloseTab(menu.tabId); setMenu(null); }}>Close tab</button>
        </div>
      )}

      {/* Group context menu */}
    {/* Render group menu anchored under the group header */}
    {groupMenu && (() => {
        const g = groups.find(x => x.id === groupMenu.groupId);
        if (!g) return null;
        const colors = ['#a8c7fa','#f6a8a8','#fbdc96','#a8f0c5','#e3b8ff','#ffbfef','#bce1ff','#d2d2d2'];
        return (
          <div className="ctx-menu" onClick={(e) => e.stopPropagation()}>
            <button onClick={() => { setRenamingGroup(g.id); setGroupMenu(null); }}>Rename</button>
            <div className="ctx-sub">
              <div className="ctx-sub-title">Color</div>
              <div className="color-row">
                {colors.map((c, i) => (
                  <button key={c} className={`color-swatch color-${i+1}`} title={`Color ${i+1}`} aria-label={`Color ${i+1}`} onClick={() => { setGroupColor(g.id, i); setGroupMenu(null); }} />
                ))}
              </div>
            </div>
            <button onClick={() => { toggleCollapse(g.id); setGroupMenu(null); }}>{g.collapsed ? 'Expand group' : 'Collapse group'}</button>
            <button onClick={() => { deleteGroup(g.id); setGroupMenu(null); }}>Ungroup</button>
            <button onClick={() => { closeGroup(g.id); setGroupMenu(null); }}>Close group</button>
          </div>
        );
      })()}
    </div>
  );
};

type Shortcut = { title: string; url: string; icon?: string };

const StartPage: React.FC<{ onSearch: (q: string) => void; onOpen: (u: string) => void; shortcuts?: (Shortcut | null)[] }> = ({ onSearch, onOpen, shortcuts }) => {
  const { t } = useTranslation();
  const [q, setQ] = useState('');
  const fallback: (Shortcut | null)[] = new Array(12).fill(null);
  const initial: (Shortcut | null)[] = Array.isArray(shortcuts) && shortcuts.length
    ? shortcuts.slice(0, 12).concat(new Array(Math.max(0, 12 - shortcuts.length)).fill(null)).slice(0, 12)
    : fallback;
  const [items, setItems] = useState<(Shortcut | null)[]>(initial);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formUrl, setFormUrl] = useState('');

  // Keep local items in sync if settings-provided shortcuts change
  useEffect(() => {
    const next = Array.isArray(shortcuts) && shortcuts.length
      ? shortcuts.slice(0, 12).concat(new Array(Math.max(0, 12 - shortcuts.length)).fill(null)).slice(0, 12)
      : fallback;
    setItems(next);
  }, [JSON.stringify(shortcuts)]);

  const removeAt = async (idx: number) => {
    try {
      const next = items.slice();
      next[idx] = null;
      setItems(next);
      // Persist as custom shortcuts list
      const saved = await (window as any).kymera.saveSettings({ shortcuts: next });
      try { window.postMessage({ __kymera: true, type: 'shortcuts:changed', shortcuts: next, settings: saved }, '*'); } catch {}
    } catch { /* noop */ }
  };

  const openAdd = (idx?: number) => {
    const i = typeof idx === 'number' ? idx : (items.findIndex(x => x === null));
    if (i < 0) return; // no free slot
    setEditingIndex(i);
    const existing = items[i];
    setFormTitle(existing?.title || '');
    setFormUrl(existing?.url || '');
  };

  const saveShortcut = async () => {
    if (editingIndex === null) return;
    const title = formTitle.trim();
    let url = formUrl.trim();
    if (!title || !url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    const next = items.slice();
    next[editingIndex] = { title, url };
    setItems(next);
    setEditingIndex(null);
    const saved = await (window as any).kymera.saveSettings({ shortcuts: next });
    try { window.postMessage({ __kymera: true, type: 'shortcuts:changed', shortcuts: next, settings: saved }, '*'); } catch {}
  };

  const letterFor = (title: string) => (title || '?').trim().charAt(0).toUpperCase();

  return (
    <div className="start">
      <h1>Kymera</h1>
      <div className="search-wrap">
        <input
          className="search"
          autoFocus
          placeholder={t('Search the web') || 'Search the web'}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && onSearch(q)}
        />
        <button
          className="search-btn"
          title={t('Search') || 'Search'}
          onClick={() => onSearch(q)}
        >
          <span className="icon" aria-hidden>🔍</span>
          <span className="label">{t('Search') || 'Search'}</span>
        </button>
      </div>

      <div className="shortcuts" aria-label="Shortcuts">
        <div className="shortcuts-grid">
          {items.map((sc, i) => sc ? (
            <button key={`${sc.url}-${i}`} className="shortcut-card" title={sc.title} onClick={() => onOpen(sc.url)}>
              <button className="shortcut-remove" title={`Remove ${sc.title}`} aria-label={`Remove ${sc.title}`} onClick={(e) => { e.stopPropagation(); removeAt(i); }}>✕</button>
              <div className="shortcut-icon" aria-hidden>{sc.icon || letterFor(sc.title)}</div>
              <div className="shortcut-title">{sc.title}</div>
            </button>
          ) : (
            <button key={`empty-${i}`} className="shortcut-card empty" onClick={() => openAdd(i)} title={t('Add shortcut') || 'Add shortcut'}>
              <div className="shortcut-icon plus" aria-hidden>+</div>
              <div className="shortcut-title">{t('Add shortcut') || 'Add shortcut'}</div>
            </button>
          ))}
          {/* No extra add tile; placeholders provide Add Shortcut affordance */}
        </div>
        {items.filter(Boolean).length < 12 && (
          <div className="shortcuts-actions">
            <button className="add-shortcut-btn" onClick={() => openAdd()} title={t('Add shortcut') || 'Add shortcut'}>{t('Add Shortcut') || 'Add Shortcut'}</button>
          </div>
        )}
      </div>

      {editingIndex !== null && (
  <div className="shortcut-modal" role="dialog" aria-modal="true" aria-label={t('Add shortcut') || 'Add shortcut'} onClick={() => setEditingIndex(null)}>
          <div className="shortcut-modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div className="modal-icon">
                <span>🔗</span>
              </div>
              <div className="modal-text">
                <h3>{items[editingIndex] ? (t('Edit shortcut') || 'Edit shortcut') : (t('Add shortcut') || 'Add shortcut')}</h3>
                <p>{t('Create a quick link to your favorite website') || 'Create a quick link to your favorite website'}</p>
              </div>
              <button className="modal-close" onClick={() => setEditingIndex(null)} aria-label="Close">×</button>
            </div>
            
            <div className="modal-body">
              <div className="form-group">
                <label htmlFor="shortcut-title">{t('Name') || 'Name'}</label>
                <input 
                  id="shortcut-title"
                  type="text"
                  value={formTitle} 
                  onChange={(e) => setFormTitle(e.target.value)} 
                  placeholder={t('e.g. My Favorite Site') || 'e.g. My Favorite Site'}
                  autoFocus
                  onKeyDown={(e) => e.key === 'Enter' && document.getElementById('shortcut-url')?.focus()}
                />
              </div>
              
              <div className="form-group">
                <label htmlFor="shortcut-url">URL</label>
                <input 
                  id="shortcut-url"
                  type="url"
                  value={formUrl} 
                  onChange={(e) => setFormUrl(e.target.value)} 
                  placeholder="https://example.com"
                  onKeyDown={(e) => e.key === 'Enter' && saveShortcut()}
                />
                <div className="input-hint">
                  {formUrl && !/^https?:\/\//i.test(formUrl.trim()) && (
                    <span className="auto-complete">{t('Will be saved as: https://') || 'Will be saved as: https://'}{formUrl.trim()}</span>
                  )}
                </div>
              </div>

              {formTitle && formUrl && (
                <div className="shortcut-preview">
                  <div className="preview-label">{t('Preview:') || 'Preview:'}</div>
                  <div className="preview-card">
                    <div className="preview-icon">{letterFor(formTitle)}</div>
                    <div className="preview-title">{formTitle}</div>
                  </div>
                </div>
              )}
            </div>
            
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setEditingIndex(null)}>{t('Cancel') || 'Cancel'}</button>
              <button 
                className="btn-primary" 
                onClick={saveShortcut} 
                disabled={!formTitle.trim() || !formUrl.trim()}
              >
                {(items[editingIndex] ? (t('Update') || 'Update') : (t('Add') || 'Add')) + ' ' + (t('Shortcut') || 'Shortcut')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

type HistoryPageProps = {
  items: HistoryEntry[];
  enabled: boolean;
  onOpen: (url: string) => void;
  onClear: (range: '7' | '30' | 'all') => void;
};

const HistoryPage: React.FC<HistoryPageProps> = ({ items, enabled, onOpen, onClear }) => {
  const [q, setQ] = useState('');
  const [selectedPeriod, setSelectedPeriod] = useState<'today' | 'yesterday' | 'week' | 'month' | 'all'>('all');
  const [clearingState, setClearingState] = useState<'7' | '30' | 'all' | null>(null);
  
  const handleClear = async (range: '7' | '30' | 'all') => {
    setClearingState(range);
    try {
      await onClear(range);
  // Brief visual feedback
  setTimeout(() => setClearingState(null), 600);
    } catch {
      setClearingState(null);
    }
  };
  
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    let filteredItems = items;
    
    // Filter by search term
    if (term) {
      filteredItems = items.filter(h => 
        (h.title || '').toLowerCase().includes(term) || 
        h.url.toLowerCase().includes(term)
      );
    }
    
    // Filter by time period
    const now = Date.now();
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const yesterday = new Date(today);
    yesterday.setDate(yesterday.getDate() - 1);
    
    switch (selectedPeriod) {
      case 'today':
        filteredItems = filteredItems.filter(h => h.ts >= today.getTime());
        break;
      case 'yesterday':
        filteredItems = filteredItems.filter(h => h.ts >= yesterday.getTime() && h.ts < today.getTime());
        break;
      case 'week':
        filteredItems = filteredItems.filter(h => h.ts >= now - 7 * 24 * 60 * 60 * 1000);
        break;
      case 'month':
        filteredItems = filteredItems.filter(h => h.ts >= now - 30 * 24 * 60 * 60 * 1000);
        break;
      default:
        break;
    }
    
    return filteredItems;
  }, [q, items, selectedPeriod]);

  function labelForDay(ts: number) {
    const d = new Date(ts);
    const today = new Date();
    const yest = new Date(); yest.setDate(today.getDate() - 1);
    const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
    if (sameDay(d, today)) return 'Today';
    if (sameDay(d, yest)) return 'Yesterday';
    return d.toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  }

  const groups = useMemo(() => {
    const m = new Map<string, HistoryEntry[]>();
    for (const it of filtered) {
      const k = labelForDay(it.ts);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(it);
    }
    // Sort groups by most recent first
    return Array.from(m.entries()).sort((a, b) => {
      const aDate = a[1][0]?.ts || 0;
      const bDate = b[1][0]?.ts || 0;
      return bDate - aDate;
    });
  }, [filtered]);

  const totalItems = items.length;
  const filteredCount = filtered.length;

  return (
    <div className="history-page">
      <div className="history-header">
        <div className="history-title-section">
          <h2>Browsing History</h2>
          <div className="history-stats">
            {filteredCount !== totalItems ? (
              <span>Showing {filteredCount} of {totalItems} items</span>
            ) : (
              <span>{totalItems} {totalItems === 1 ? 'item' : 'items'}</span>
            )}
          </div>
        </div>
        
        {!enabled && (
          <div className="history-disabled-notice">
            <div className="notice-content">
              <span className="notice-icon">⚠️</span>
              <div>
                <strong>History is turned off</strong>
                <p>Enable it in Settings to keep a record of pages you visit.</p>
              </div>
              <button className="primary" onClick={() => onOpen('kymera://settings')}>
                Open Settings
              </button>
            </div>
          </div>
        )}
        
        <div className="history-controls">
          <div className="search-section">
            <div className="search-input-wrapper">
              <span className="search-icon">🔍</span>
              <input 
                className="history-search"
                placeholder="Search your history..." 
                value={q} 
                onChange={(e) => setQ(e.target.value)} 
                autoFocus={enabled}
              />
              {q && (
                <button className="clear-search" onClick={() => setQ('')} title="Clear search">
                  ✕
                </button>
              )}
            </div>
          </div>
          
          <div className="filter-section">
            <div className="time-filters">
              {(['all', 'today', 'yesterday', 'week', 'month'] as const).map(period => (
                <button
                  key={period}
                  className={`filter-btn ${selectedPeriod === period ? 'active' : ''}`}
                  onClick={() => setSelectedPeriod(period)}
                >
                  {period === 'all' ? 'All time' : 
                   period === 'week' ? 'Past week' :
                   period === 'month' ? 'Past month' :
                   period.charAt(0).toUpperCase() + period.slice(1)}
                </button>
              ))}
            </div>
          </div>
          
          <div className="clear-section">
            <div className="clear-controls">
              <span className="clear-label">Clear history:</span>
              <div className="clear-buttons">
                <button 
                  type="button" 
                  aria-label="Clear last 7 days" 
                  className={`clear-btn ${clearingState === '7' ? 'clearing' : ''}`}
                  onClick={() => handleClear('7')}
                  disabled={clearingState !== null}
                >
                  <span className="clear-btn-text">Last 7 days</span>
                </button>
                <button 
                  type="button" 
                  aria-label="Clear last 30 days" 
                  className={`clear-btn ${clearingState === '30' ? 'clearing' : ''}`}
                  onClick={() => handleClear('30')}
                  disabled={clearingState !== null}
                >
                  <span className="clear-btn-text">Last 30 days</span>
                </button>
                <button 
                  type="button" 
                  aria-label="Clear all history" 
                  className={`clear-btn danger ${clearingState === 'all' ? 'clearing' : ''}`}
                  onClick={() => handleClear('all')}
                  disabled={clearingState !== null}
                >
                  <span className="clear-btn-text">All history</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="history-content">
        {filteredCount === 0 ? (
          <div className="empty-state">
            {!enabled ? null : q ? (
              <div className="empty-search">
                <span className="empty-icon">🔍</span>
                <h3>No results found</h3>
                <p>Try adjusting your search or time filter</p>
              </div>
            ) : (
              <div className="empty-history">
                <span className="empty-icon">📖</span>
                <h3>No browsing history</h3>
                <p>Pages you visit will appear here</p>
              </div>
            )}
          </div>
        ) : (
          <div className="history-timeline">
            {groups.map(([day, entries]) => (
              <div key={day} className="history-day-group">
                <div className="day-header">
                  <h3 className="day-title">{day}</h3>
                  <span className="day-count">{entries.length} {entries.length === 1 ? 'item' : 'items'}</span>
                </div>
                <div className="day-entries">
                  {entries.map(entry => {
                    let hostname = '';
                    try {
                      hostname = new URL(entry.url).hostname.replace(/^www\./, '');
                    } catch {
                      hostname = entry.url;
                    }
                    
                    return (
                      <div key={entry.id} className="history-entry">
                        <button className="entry-button" onClick={() => onOpen(entry.url)}>
                          <div className="entry-favicon">
                            <span className="favicon-placeholder">🌐</span>
                          </div>
                          <div className="entry-content">
                            <div className="entry-title">{entry.title || hostname}</div>
                            <div className="entry-details">
                              <span className="entry-url">{hostname}</span>
                                                           <span className="entry-separator">•</span>
                              <span className="entry-time">{new Date(entry.ts).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          </div>
                          <div className="entry-actions">
                            <span className="visit-arrow">→</span>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
