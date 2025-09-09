import React, { useEffect, useMemo, useState } from 'react';

type Settings = {
  searchEngine: string;
  homepage: string;
  theme: 'system' | 'light' | 'dark';
  doNotTrack: boolean;
  security?: { httpsOnly: boolean; allowInsecureLocalhost: boolean; allowCertBypass: boolean; blockPopups: boolean };
  web3?: { walletConnectProjectId?: string; chains?: number[]; preferredWallet?: string };
  media?: { autoplay?: 'allow' | 'limit' | 'block'; muteByDefault?: boolean; preferredMicId?: string; preferredCamId?: string; preferredSpeakerId?: string; rememberDecisions?: boolean };
  startup?: { mode: 'home' | 'restore' | 'custom'; urls?: string[] };
  zoom?: number;
  downloadsDir?: string;
  permissions?: { location: boolean; camera: boolean; microphone: boolean; notifications: boolean };
  // History
  historyEnabled?: boolean;
};

const ENGINES = [
  { name: 'DuckDuckGo', tpl: 'https://duckduckgo.com/?q=%s' },
  { name: 'Google', tpl: 'https://www.google.com/search?q=%s' },
  { name: 'Brave', tpl: 'https://search.brave.com/search?q=%s' },
  { name: 'Bing', tpl: 'https://www.bing.com/search?q=%s' },
  { name: 'Custom', tpl: '' },
];

export const SettingsPage: React.FC<{
  onSaved?: (s: Settings) => void;
  web3Status?: { connected: boolean; accounts: string[]; chainId: number | null };
  onConnectWallet?: (preferred?: string) => void;
  onDisconnectWallet?: () => void;
}> = ({ onSaved, web3Status, onConnectWallet, onDisconnectWallet }) => {
  const [loading, setLoading] = useState(true);
  const [activeSection, setActiveSection] = useState('general');
  const [s, setS] = useState<Settings>({
    searchEngine: ENGINES[0].tpl,
    homepage: 'kymera://home',
  theme: 'light',
    doNotTrack: false,
    security: { httpsOnly: false, allowInsecureLocalhost: true, allowCertBypass: false, blockPopups: true },
  web3: { walletConnectProjectId: '', chains: [1], preferredWallet: '' },
  media: { autoplay: 'limit', muteByDefault: false, preferredMicId: '', preferredCamId: '', preferredSpeakerId: '', rememberDecisions: true },
    historyEnabled: true,
  });
  const [clear7, setClear7] = useState(false);
  const [clear30, setClear30] = useState(false);
  const [clearAll, setClearAll] = useState(false);
  
  // Browsing data states
  const [cacheSize, setCacheSize] = useState<number>(0);
  const [cookiesCount, setCookiesCount] = useState<number>(0);
  const [clearingStates, setClearingStates] = useState<Record<string, boolean>>({});
  const [successStates, setSuccessStates] = useState<Record<string, boolean>>({});
  
  // Save/Reset states
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [resetSuccess, setResetSuccess] = useState(false);
  // Updates
  const [version, setVersion] = useState<string>('');
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [progress, setProgress] = useState<number>(0);

  // Media device lists
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [camDevices, setCamDevices] = useState<MediaDeviceInfo[]>([]);
  const [spkDevices, setSpkDevices] = useState<MediaDeviceInfo[]>([]);

  const refreshDevices = useMemo(() => async () => {
    try {
      const list = await navigator.mediaDevices?.enumerateDevices?.();
      if (!list) return;
      setMicDevices(list.filter(d => d.kind === 'audioinput'));
      setCamDevices(list.filter(d => d.kind === 'videoinput'));
      setSpkDevices(list.filter(d => d.kind === 'audiooutput'));
    } catch {
      setMicDevices([]); setCamDevices([]); setSpkDevices([]);
    }
  }, []);

  const sections = [
    { id: 'general', title: 'General', icon: '⚙️', description: 'Search, startup, and homepage settings' },
    { id: 'appearance', title: 'Appearance', icon: '🎨', description: 'Theme, zoom, and visual preferences' },
    { id: 'privacy', title: 'Privacy & Security', icon: '🔒', description: 'Privacy controls and security settings' },
    { id: 'permissions', title: 'Permissions', icon: '🛡️', description: 'Site permissions and access controls' },
    { id: 'media', title: 'Audio & Video', icon: '🎵', description: 'Media devices and playback settings' },
    { id: 'web3', title: 'Web3', icon: '⛓️', description: 'Wallet connections and blockchain settings' },
    { id: 'downloads', title: 'Downloads', icon: '📥', description: 'Download location and management' },
    { id: 'history', title: 'History & Data', icon: '📚', description: 'Browsing history and data management' },
    { id: 'updates', title: 'Updates', icon: '🔄', description: 'App version and update settings' }
  ];

  useEffect(() => {
    (async () => {
      const cur = await (window as any).kymera.getSettings();
      setS(cur);
      setLoading(false);
  try { await refreshDevices(); } catch {}
  try { navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices as any); } catch {}
      
      // Load browsing data info
      try {
        const size = await (window as any).kymera.bd?.getCacheSize?.() || 0;
        setCacheSize(size);
        const cookies = await (window as any).kymera.bd?.listCookies?.() || [];
        setCookiesCount(cookies.length);
      } catch {
        setCacheSize(0);
        setCookiesCount(0);
      }

      // Load app version
      try {
        const v = await (window as any).kymera.updates?.getVersion?.();
        setVersion(v || '');
      } catch { /* noop */ }
    })();
  }, []);

  useEffect(() => {
    return () => { try { navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices as any); } catch {} };
  }, [refreshDevices]);

  useEffect(() => {
    const offChecking = (window as any).kymera.updates?.on?.('checking', () => setCheckingUpdate(true));
    const offAvail = (window as any).kymera.updates?.on?.('available', () => { setCheckingUpdate(false); setUpdateAvailable(true); });
    const offNA = (window as any).kymera.updates?.on?.('not-available', () => { setCheckingUpdate(false); setUpdateAvailable(false); });
    const offErr = (window as any).kymera.updates?.on?.('error', () => setCheckingUpdate(false));
    const offProg = (window as any).kymera.updates?.on?.('progress', (p:any) => setProgress(p?.percent ? Math.min(100, Math.max(0, p.percent)) : 0));
    const offDone = (window as any).kymera.updates?.on?.('downloaded', () => { setDownloaded(true); setUpdateAvailable(false); setCheckingUpdate(false); setProgress(100); });
    return () => { offChecking?.(); offAvail?.(); offNA?.(); offErr?.(); offProg?.(); offDone?.(); };
  }, []);

  const engineChoice = useMemo(() => {
    const match = ENGINES.find(e => e.tpl && e.tpl === s.searchEngine);
    return match ? match.name : 'Custom';
  }, [s.searchEngine]);

  async function save() {
    setSaving(true);
    try {
      const saved = await (window as any).kymera.saveSettings(s);
      onSaved?.(saved);
      setSaveSuccess(true);
      
      // Clear success indicator after 2 seconds
      setTimeout(() => {
        setSaveSuccess(false);
      }, 2000);
    } catch {
      // Handle error if needed
    } finally {
      setSaving(false);
    }
  }

  async function handleReset() {
    setResetting(true);
    try {
      const next = await (window as any).kymera.resetSettings();
      setS(next);
      onSaved?.(next);
      setResetSuccess(true);
      
      // Clear success indicator after 2 seconds
      setTimeout(() => {
        setResetSuccess(false);
      }, 2000);
    } catch {
      // Handle error if needed
    } finally {
      setResetting(false);
    }
  }

  function setEngineByName(name: string) {
    const def = ENGINES.find(e => e.name === name);
    if (!def) return;
    setS({ ...s, searchEngine: def.tpl });
  }

  function setCustomEngine(v: string) {
    setS({ ...s, searchEngine: v });
  }

  // Enhanced clearing functions with visual feedback
  async function handleClearAction(action: string, clearFn: () => Promise<any>) {
    setClearingStates(prev => ({ ...prev, [action]: true }));
    try {
      await clearFn();
      setSuccessStates(prev => ({ ...prev, [action]: true }));
      
      // Refresh data counts
      if (action === 'cache') {
        setCacheSize(0);
      } else if (action === 'cookies') {
        setCookiesCount(0);
      } else if (action === 'all') {
        setCacheSize(0);
        setCookiesCount(0);
      }
      
      // Clear success indicator after 2 seconds
      setTimeout(() => {
        setSuccessStates(prev => ({ ...prev, [action]: false }));
      }, 2000);
    } catch {
      // Handle error if needed
    } finally {
      setClearingStates(prev => ({ ...prev, [action]: false }));
    }
  }

  return (
    <div className="settings">
      <h2>Settings</h2>
      {loading ? <div>Loading…</div> : (
        <div className="settings-sections">
          <section>
            <h3>History</h3>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={s.historyEnabled !== false} onChange={(e) => setS({ ...s, historyEnabled: e.target.checked })} />
                <span>Save browsing history</span>
              </label>
            </div>
            <div className="history-clear-section">
              <h4>Clear history</h4>
              <div className="clear-options">
                <div className="clear-checkboxes">
                  <label className="switch">
                    <input type="checkbox" checked={clear7} onChange={(e) => { setClear7(e.target.checked); if (e.target.checked) { setClear30(false); setClearAll(false); } }} />
                    <span>Last 7 days</span>
                  </label>
                  <label className="switch">
                    <input type="checkbox" checked={clear30} onChange={(e) => { setClear30(e.target.checked); if (e.target.checked) { setClear7(false); setClearAll(false); } }} />
                    <span>Last 30 days</span>
                  </label>
                  <label className="switch">
                    <input type="checkbox" checked={clearAll} onChange={(e) => { setClearAll(e.target.checked); if (e.target.checked) { setClear7(false); setClear30(false); } }} />
                    <span>All history</span>
                  </label>
                </div>
                <button
                  className="clear-history-btn"
                  disabled={!clear7 && !clear30 && !clearAll}
                  onClick={async () => {
                    const items: Array<{ id: string; title: string; url: string; ts: number }> = await (window as any).kymera.getHistory?.();
                    const now = Date.now();
                    let next: typeof items = items;
                    if (clearAll) next = [];
                    else if (clear7) next = items.filter(h => h.ts < (now - 7*24*60*60*1000));
                    else if (clear30) next = items.filter(h => h.ts < (now - 30*24*60*60*1000));
                    await (window as any).kymera.saveHistory?.(next);
                    try { window.postMessage({ __kymera: true, type: 'history:changed' }, '*'); } catch {}
                    setClear7(false); setClear30(false); setClearAll(false);
                  }}
                >
                  Clear
                </button>
              </div>
            </div>
          </section>
          <section>
            <h3>Updates</h3>
            <div className="field-row">
              <label>Version</label>
              <div>{version || '—'}</div>
            </div>
            <div className="actions">
              <button
                className={`clear-btn ${checkingUpdate ? 'clearing' : ''}`}
                disabled={checkingUpdate}
                onClick={async () => { setCheckingUpdate(true); try { await (window as any).kymera.updates?.check?.(); } finally { /* event-driven */ } }}
              >
                {checkingUpdate ? 'Checking…' : 'Check for updates'}
              </button>
              {updateAvailable && !downloaded && (
                <span>Update available. Downloading… {progress ? `${progress.toFixed(0)}%` : ''}</span>
              )}
              {downloaded && (
                <button className="clear-btn primary" onClick={() => (window as any).kymera.updates?.quitAndInstall?.()}>Restart to update</button>
              )}
            </div>
          </section>
          <section>
            <h3>Search</h3>
            <div className="field-row">
              <label>Default search engine</label>
              <select title="Default search engine" value={engineChoice} onChange={(e) => setEngineByName(e.target.value)}>
                {ENGINES.map(e => <option key={e.name} value={e.name}>{e.name}</option>)}
              </select>
            </div>
            {engineChoice === 'Custom' && (
              <div className="field-row">
                <input value={s.searchEngine} onChange={(e) => setCustomEngine(e.target.value)} placeholder="https://example.com/?q=%s" />
              </div>
            )}
          </section>
          
          <section>
            <h3>On startup</h3>
            <div className="field-row">
              <label>Behavior</label>
              <select title="On startup" value={s.startup?.mode || 'home'} onChange={(e) => setS({ ...s, startup: { ...(s.startup||{ urls: [] }), mode: e.target.value as any } })}>
                <option value="home">Open the homepage</option>
                <option value="restore">Continue where you left off</option>
                <option value="custom">Open a specific set of pages</option>
              </select>
            </div>
            <div className="field-row">
              <label>Homepage</label>
              <input value={s.homepage} onChange={(e) => setS({ ...s, homepage: e.target.value })} placeholder="kymera://home or https://…" />
            </div>
            {s.startup?.mode === 'custom' && (
              <div className="field-row">
                <label>Pages (comma separated)</label>
                <input value={(s.startup?.urls||[]).join(', ')} onChange={(e) => setS({ ...s, startup: { mode: 'custom', urls: e.target.value.split(',').map(v=>v.trim()).filter(Boolean) } })} placeholder="https://..., https://..." />
              </div>
            )}
          </section>

          <section>
            <h3>Privacy & security</h3>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={s.doNotTrack} onChange={(e) => setS({ ...s, doNotTrack: e.target.checked })} />
                <span>Send a "Do Not Track" request</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.security?.httpsOnly} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), httpsOnly: e.target.checked } })} />
                <span>HTTPS-Only mode (block http://)</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={s.security?.blockPopups !== false} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), blockPopups: e.target.checked } })} />
                <span>Block pop-ups</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.security?.allowInsecureLocalhost} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowInsecureLocalhost: e.target.checked } })} />
                <span>Allow insecure certificates for localhost</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.security?.allowCertBypass} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowCertBypass: e.target.checked } })} />
                <span>Allow manual certificate bypass (per host)</span>
              </label>
            </div>
            <div className="actions">
              <button 
                className={`clear-btn ${clearingStates.cache ? 'clearing' : ''} ${successStates.cache ? 'success' : ''}`}
                disabled={clearingStates.cache || cacheSize === 0}
                onClick={() => handleClearAction('cache', () => (window as any).kymera.clearBrowsingData('cache'))}
              >
                {clearingStates.cache ? 'Clearing...' : successStates.cache ? '✓ Cleared' : `Clear cache${cacheSize > 0 ? ` (${(cacheSize / 1024 / 1024).toFixed(1)} MB)` : ''}`}
              </button>
              <button 
                className={`clear-btn ${clearingStates.cookies ? 'clearing' : ''} ${successStates.cookies ? 'success' : ''}`}
                disabled={clearingStates.cookies || cookiesCount === 0}
                onClick={() => handleClearAction('cookies', () => (window as any).kymera.clearBrowsingData('cookies'))}
              >
                {clearingStates.cookies ? 'Clearing...' : successStates.cookies ? '✓ Cleared' : `Clear cookies${cookiesCount > 0 ? ` (${cookiesCount})` : ''}`}
              </button>
              <button 
                className={`clear-btn ${clearingStates.storage ? 'clearing' : ''} ${successStates.storage ? 'success' : ''}`}
                disabled={clearingStates.storage}
                onClick={() => handleClearAction('storage', () => (window as any).kymera.clearBrowsingData('storage'))}
              >
                {clearingStates.storage ? 'Clearing...' : successStates.storage ? '✓ Cleared' : 'Clear site storage'}
              </button>
              <button 
                className={`clear-btn danger ${clearingStates.all ? 'clearing' : ''} ${successStates.all ? 'success' : ''}`}
                disabled={clearingStates.all || (cacheSize === 0 && cookiesCount === 0)}
                onClick={() => handleClearAction('all', () => (window as any).kymera.clearBrowsingData('all'))}
              >
                {clearingStates.all ? 'Clearing...' : successStates.all ? '✓ Cleared' : 'Clear all'}
              </button>
            </div>
            <div className="field-row">
              <label>Private browsing</label>
              <div>
                Use the toolbar’s 🕶️ button to open a private tab. Private tabs use an isolated session and don’t save history.
              </div>
            </div>
          </section>

          <section>
            <h3>Appearance</h3>
            <div className="field-row">
              <label>Theme</label>
              <select 
                title="Theme" 
                value={s.theme} 
                onChange={async (e) => {
                  const theme = e.target.value as 'system' | 'light' | 'dark';
                  setS({ ...s, theme });
                  try {
                    if ((theme || 'system') === 'system') document.documentElement.removeAttribute('data-theme');
                    else document.documentElement.setAttribute('data-theme', theme);
                    await (window as any).kymera.saveSettings({ theme });
                  } catch {
                    // ignore
                  }
                }}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </div>
            <div className="field-row">
              <label>Page zoom</label>
              <div className="row gap8">
                <select
                  title="Page zoom"
                  value={Math.round(((s.zoom ?? 1) * 100))}
                  onChange={async (e) => {
                    const percent = Math.max(25, Math.min(500, Number(e.target.value) || 100));
                    const factor = percent / 100;
                    setS({ ...s, zoom: factor });
                    try { await (window as any).kymera.saveSettings({ zoom: factor }); } catch {}
                    try { window.postMessage({ __kymera: true, type: 'zoom:changed', zoom: factor }, '*'); } catch {}
                  }}
                >
                  {[25,50,75,100,125,150,200,250,300,400,500].map(v => (
                    <option key={v} value={v}>{v}%</option>
                  ))}
                </select>
                <button
                  onClick={async () => {
                    const factor = 1;
                    setS({ ...s, zoom: factor });
                    try { await (window as any).kymera.saveSettings({ zoom: factor }); } catch {}
                    try { window.postMessage({ __kymera: true, type: 'zoom:changed', zoom: factor }, '*'); } catch {}
                  }}
                  disabled={Math.round(((s.zoom ?? 1) * 100)) === 100}
                >
                  Reset (100%)
                </button>
              </div>
            </div>
          </section>

          <section>
            <h3>Permissions</h3>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.permissions?.location} onChange={async (e) => {
                  const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                  const next = { ...s, permissions: { ...p, location: e.target.checked } } as Settings;
                  setS(next);
                  try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                }} />
                <span>Allow sites to access your location</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.permissions?.camera} onChange={async (e) => {
                  const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                  const next = { ...s, permissions: { ...p, camera: e.target.checked } } as Settings;
                  setS(next);
                  try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                  // Prompt once to reveal labels
                  if (e.target.checked) {
                    try { const stream = await navigator.mediaDevices.getUserMedia({ video: true }); stream.getTracks().forEach(t => t.stop()); } catch {}
                    try { await refreshDevices(); } catch {}
                  }
                }} />
                <span>Allow camera access</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.permissions?.microphone} onChange={async (e) => {
                  const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                  const next = { ...s, permissions: { ...p, microphone: e.target.checked } } as Settings;
                  setS(next);
                  try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                  // Prompt once to reveal labels
                  if (e.target.checked) {
                    try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(t => t.stop()); } catch {}
                    try { await refreshDevices(); } catch {}
                  }
                }} />
                <span>Allow microphone access</span>
              </label>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.permissions?.notifications} onChange={(e) => {
                  const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                  setS({ ...s, permissions: { ...p, notifications: e.target.checked } });
                }} />
                <span>Allow notifications</span>
              </label>
            </div>
          </section>

          <section>
            <h3>Audio & Video</h3>
            <div className="field-row">
              <label>Autoplay</label>
              <select
                title="Autoplay policy"
                value={s.media?.autoplay || 'limit'}
                onChange={async (e) => {
                  const autoplay = e.target.value as 'allow' | 'limit' | 'block';
                  setS({ ...s, media: { ...(s.media||{}), autoplay } });
                  try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), autoplay } }); } catch {}
                  try { window.postMessage({ __kymera: true, type: 'media:policy', autoplay }, '*'); } catch {}
                }}
              >
                <option value="allow">Allow</option>
                <option value="limit">Allow only with user gesture</option>
                <option value="block">Block</option>
              </select>
            </div>
            <div className="field-row switch-row">
              <label className="switch">
                <input type="checkbox" checked={!!s.media?.muteByDefault}
                  onChange={async (e) => {
                    const muteByDefault = e.target.checked;
                    setS({ ...s, media: { ...(s.media||{}), muteByDefault } });
                    try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), muteByDefault } }); } catch {}
                    try { window.postMessage({ __kymera: true, type: 'media:muteDefault', muteByDefault }, '*'); } catch {}
                  }} />
                <span>Start tabs muted</span>
              </label>
            </div>
            <div className="field-row">
              <label>Microphone</label>
              <select title="Preferred microphone" value={s.media?.preferredMicId || ''}
                onChange={async (e) => {
                  const preferredMicId = e.target.value;
                  setS({ ...s, media: { ...(s.media||{}), preferredMicId } });
                  try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredMicId } }); } catch {}
                  try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'mic', id: preferredMicId }, '*'); } catch {}
                }}
              >
                <option value="">System default</option>
                {micDevices.map(d => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label || `Mic ${d.deviceId.slice(0,6)}…`}</option>
                ))}
              </select>
              <button onClick={refreshDevices}>Refresh</button>
            </div>
            <div className="field-row">
              <label>Camera</label>
              <select title="Preferred camera" value={s.media?.preferredCamId || ''}
                onChange={async (e) => {
                  const preferredCamId = e.target.value;
                  setS({ ...s, media: { ...(s.media||{}), preferredCamId } });
                  try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredCamId } }); } catch {}
                  try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'cam', id: preferredCamId }, '*'); } catch {}
                }}
              >
                <option value="">System default</option>
                {camDevices.map(d => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label || `Cam ${d.deviceId.slice(0,6)}…`}</option>
                ))}
              </select>
              <button onClick={refreshDevices}>Refresh</button>
            </div>
            <div className="field-row">
              <label>Speakers</label>
              <select title="Preferred speaker" value={s.media?.preferredSpeakerId || ''}
                onChange={async (e) => {
                  const preferredSpeakerId = e.target.value;
                  setS({ ...s, media: { ...(s.media||{}), preferredSpeakerId } });
                  try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredSpeakerId } }); } catch {}
                  try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'spk', id: preferredSpeakerId }, '*'); } catch {}
                }}
              >
                <option value="">System default</option>
                {spkDevices.map(d => (
                  <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${d.deviceId.slice(0,6)}…`}</option>
                ))}
              </select>
              <button onClick={refreshDevices}>Refresh</button>
            </div>
            <div className="field-row">
              <label>Test devices</label>
              <div className="row gap8">
                <button onClick={async () => {
                  try { await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch {}
                }}>Test mic</button>
                <button onClick={async () => {
                  try { await navigator.mediaDevices.getUserMedia({ video: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch {}
                }}>Test camera</button>
                <button onClick={async () => {
                  try {
                    const a = new Audio();
                    a.src = 'data:audio/mp3;base64,//uQZAAAAAAAAAAAAAAAAAAAA'; // tiny silent placeholder
                    a.play().catch(()=>{});
                    setTimeout(() => { try { a.pause(); a.src=''; } catch {} }, 1000);
                  } catch {}
                }}>Test speakers</button>
              </div>
            </div>
          </section>

          <section>
            <h3>Downloads</h3>
            <div className="field-row">
              <label>Download location</label>
              <div className="row gap8">
                <input value={s.downloadsDir || ''} placeholder="Downloads folder" readOnly />
                <button onClick={async () => { const dir = await (window as any).kymera.pickDownloadsDir(); if (dir) setS({ ...s, downloadsDir: dir }); }}>Change…</button>
                {s.downloadsDir && <button onClick={() => (window as any).kymera.openPath(s.downloadsDir!)}>Open</button>}
              </div>
            </div>
          </section>

          <section>
            <h3>Web3</h3>
            <div className="field-row">
              <label>WalletConnect Project ID</label>
              <input value={s.web3?.walletConnectProjectId || ''} onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), walletConnectProjectId: e.target.value } })} placeholder="wc_project_id" />
            </div>
            <div className="field-row">
              <label>EVM Chains (comma separated)</label>
              <input value={(s.web3?.chains||[]).join(',')} onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), chains: e.target.value.split(',').map(v=>parseInt(v.trim(),10)).filter(n=>!isNaN(n)) } })} placeholder="1,137,8453" />
            </div>
            <div className="field-row">
              <label>Wallet</label>
              <div className="row gap8">
                <button
                  className={`clear-btn ${web3Status?.connected ? 'success' : ''}`}
                  title={web3Status?.connected ? `Connected${web3Status.accounts?.[0] ? ' • ' + web3Status.accounts[0] : ''}${web3Status?.chainId ? ` • chain ${web3Status.chainId}` : ''}` : 'Connect with WalletConnect'}
                  onClick={() => onConnectWallet?.()}
                  disabled={!s.web3?.walletConnectProjectId}
                >
                  {web3Status?.connected ? 'Connected' : 'Connect'}
                </button>
                {web3Status?.connected && (
                  <button className="clear-btn" onClick={() => onDisconnectWallet?.()}>Disconnect</button>
                )}
              </div>
            </div>
            <div className="field-row">
              <label>Quick connect</label>
              <div className="row gap8 wrap">
                {[
                  { key: 'metamask', label: 'MetaMask' },
                  { key: 'coinbase', label: 'Coinbase' },
                  { key: 'rainbow', label: 'Rainbow' },
                  { key: 'trust', label: 'Trust Wallet' },
                  { key: 'ledger', label: 'Ledger Live' },
                ].map(w => (
                  <button key={w.key} className="clear-btn" disabled={!s.web3?.walletConnectProjectId} onClick={() => { setS({ ...s, web3: { ...(s.web3||{}), preferredWallet: w.key } }); onConnectWallet?.(w.key); }}>
                    {w.label}
                  </button>
                ))}
              </div>
            </div>
          </section>

          <div className="actions end">
            <button 
              className={`clear-btn ${resetting ? 'clearing' : ''} ${resetSuccess ? 'success' : ''}`}
              disabled={resetting || saving}
              onClick={handleReset}
            >
              {resetting ? 'Resetting...' : resetSuccess ? '✓ Reset' : 'Reset'}
            </button>
            <button 
              className={`clear-btn primary ${saving ? 'clearing' : ''} ${saveSuccess ? 'success' : ''}`}
              disabled={saving || resetting}
              onClick={save}
            >
              {saving ? 'Saving...' : saveSuccess ? '✓ Saved' : 'Save'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
