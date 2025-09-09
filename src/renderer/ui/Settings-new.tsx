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

  const engineChoice = ENGINES.find(e => e.tpl === s.searchEngine)?.name || 'Custom';
  
  const setEngineByName = (name: string) => {
    const engine = ENGINES.find(e => e.name === name);
    if (engine) setS({ ...s, searchEngine: engine.tpl });
  };
  
  const setCustomEngine = (tpl: string) => setS({ ...s, searchEngine: tpl });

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
    
    return () => {
      try { 
        offChecking?.(); offAvail?.(); offNA?.(); offErr?.(); offProg?.(); offDone?.(); 
      } catch {}
    };
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await (window as any).kymera.saveSettings(s);
      setSaveSuccess(true);
      onSaved?.(s);
      setTimeout(() => setSaveSuccess(false), 2000);
    } catch {}
    setSaving(false);
  };

  const handleReset = async () => {
    setResetting(true);
    try {
      await (window as any).kymera.resetSettings();
      const fresh = await (window as any).kymera.getSettings();
      setS(fresh);
      setResetSuccess(true);
      setTimeout(() => setResetSuccess(false), 2000);
    } catch {}
    setResetting(false);
  };

  const handleClearAction = async (action: string, clearFn: () => Promise<any>) => {
    setClearingStates(prev => ({ ...prev, [action]: true }));
    try {
      await clearFn();
      setSuccessStates(prev => ({ ...prev, [action]: true }));
      
      // Update counters
      if (action === 'cache' || action === 'all') {
        setCacheSize(0);
      }
      if (action === 'cookies' || action === 'all') {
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
    <div className="settings-container">
      <div className="settings-header">
        <div className="settings-header-content">
          <h1 className="settings-title">Settings</h1>
          <p className="settings-subtitle">Customize your Kymera Browser experience</p>
        </div>
      </div>
      
      {loading ? (
        <div className="settings-loading">
          <div className="loading-spinner"></div>
          <p>Loading settings...</p>
        </div>
      ) : (
        <div className="settings-layout">
          <nav className="settings-sidebar">
            <div className="settings-nav">
              {sections.map(section => (
                <button
                  key={section.id}
                  className={`nav-item ${activeSection === section.id ? 'active' : ''}`}
                  onClick={() => setActiveSection(section.id)}
                >
                  <span className="nav-icon">{section.icon}</span>
                  <div className="nav-content">
                    <span className="nav-title">{section.title}</span>
                    <span className="nav-description">{section.description}</span>
                  </div>
                </button>
              ))}
            </div>
          </nav>
          
          <main className="settings-main">
            <div className="settings-content">
              {activeSection === 'general' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>General Settings</h2>
                    <p>Configure search engine, startup behavior, and homepage</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Search Engine</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Default search engine</label>
                        <select className="setting-input" value={engineChoice} onChange={(e) => setEngineByName(e.target.value)}>
                          {ENGINES.map(e => <option key={e.name} value={e.name}>{e.name}</option>)}
                        </select>
                      </div>
                      {engineChoice === 'Custom' && (
                        <div className="setting-item">
                          <label className="setting-label">Custom search URL</label>
                          <input 
                            className="setting-input" 
                            value={s.searchEngine} 
                            onChange={(e) => setCustomEngine(e.target.value)} 
                            placeholder="https://example.com/?q=%s" 
                          />
                          <p className="setting-help">Use %s as placeholder for search terms</p>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Startup Behavior</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">When Kymera starts</label>
                        <select 
                          className="setting-input" 
                          value={s.startup?.mode || 'home'} 
                          onChange={(e) => setS({ ...s, startup: { ...(s.startup||{ urls: [] }), mode: e.target.value as any } })}
                        >
                          <option value="home">Open the homepage</option>
                          <option value="restore">Continue where you left off</option>
                          <option value="custom">Open a specific set of pages</option>
                        </select>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">Homepage</label>
                        <input 
                          className="setting-input" 
                          value={s.homepage} 
                          onChange={(e) => setS({ ...s, homepage: e.target.value })} 
                          placeholder="kymera://home or https://..." 
                        />
                      </div>
                      {s.startup?.mode === 'custom' && (
                        <div className="setting-item">
                          <label className="setting-label">Startup pages</label>
                          <input 
                            className="setting-input" 
                            value={(s.startup?.urls||[]).join(', ')} 
                            onChange={(e) => setS({ ...s, startup: { mode: 'custom', urls: e.target.value.split(',').map(v=>v.trim()).filter(Boolean) } })} 
                            placeholder="https://..., https://..." 
                          />
                          <p className="setting-help">Separate multiple URLs with commas</p>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'appearance' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Appearance</h2>
                    <p>Customize the look and feel of your browser</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Theme</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Color theme</label>
                        <select 
                          className="setting-input" 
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
                        <p className="setting-help">Choose how Kymera Browser looks</p>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Page Zoom</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Default zoom level</label>
                        <div className="setting-row">
                          <select
                            className="setting-input"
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
                            className="setting-button secondary"
                            onClick={async () => {
                              const factor = 1;
                              setS({ ...s, zoom: factor });
                              try { await (window as any).kymera.saveSettings({ zoom: factor }); } catch {}
                              try { window.postMessage({ __kymera: true, type: 'zoom:changed', zoom: factor }, '*'); } catch {}
                            }}
                            disabled={Math.round(((s.zoom ?? 1) * 100)) === 100}
                          >
                            Reset
                          </button>
                        </div>
                        <p className="setting-help">Changes the default zoom level for new pages</p>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'privacy' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Privacy & Security</h2>
                    <p>Control your privacy and security settings</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Privacy Controls</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={s.doNotTrack} onChange={(e) => setS({ ...s, doNotTrack: e.target.checked })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Do Not Track</span>
                            <span className="toggle-description">Send a "Do Not Track" request with your browsing traffic</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Security Settings</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.security?.httpsOnly} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), httpsOnly: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">HTTPS-Only Mode</span>
                            <span className="toggle-description">Block insecure HTTP connections</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={s.security?.blockPopups !== false} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), blockPopups: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Block Pop-ups</span>
                            <span className="toggle-description">Prevent sites from opening unwanted pop-up windows</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.security?.allowInsecureLocalhost} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowInsecureLocalhost: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Allow Insecure Localhost</span>
                            <span className="toggle-description">Allow insecure certificates for localhost development</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.security?.allowCertBypass} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowCertBypass: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Manual Certificate Bypass</span>
                            <span className="toggle-description">Allow manual certificate bypass (per host)</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Clear Browsing Data</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Clear cached files and cookies</label>
                        <div className="clear-actions">
                          <button 
                            className={`setting-button ${clearingStates.cache ? 'loading' : ''} ${successStates.cache ? 'success' : ''}`}
                            disabled={clearingStates.cache || cacheSize === 0}
                            onClick={() => handleClearAction('cache', () => (window as any).kymera.clearBrowsingData('cache'))}
                          >
                            {clearingStates.cache ? 'Clearing...' : successStates.cache ? '✓ Cleared' : `Clear cache${cacheSize > 0 ? ` (${(cacheSize / 1024 / 1024).toFixed(1)} MB)` : ''}`}
                          </button>
                          <button 
                            className={`setting-button ${clearingStates.cookies ? 'loading' : ''} ${successStates.cookies ? 'success' : ''}`}
                            disabled={clearingStates.cookies || cookiesCount === 0}
                            onClick={() => handleClearAction('cookies', () => (window as any).kymera.clearBrowsingData('cookies'))}
                          >
                            {clearingStates.cookies ? 'Clearing...' : successStates.cookies ? '✓ Cleared' : `Clear cookies${cookiesCount > 0 ? ` (${cookiesCount})` : ''}`}
                          </button>
                          <button 
                            className={`setting-button ${clearingStates.storage ? 'loading' : ''} ${successStates.storage ? 'success' : ''}`}
                            disabled={clearingStates.storage}
                            onClick={() => handleClearAction('storage', () => (window as any).kymera.clearBrowsingData('storage'))}
                          >
                            {clearingStates.storage ? 'Clearing...' : successStates.storage ? '✓ Cleared' : 'Clear site storage'}
                          </button>
                          <button 
                            className={`setting-button danger ${clearingStates.all ? 'loading' : ''} ${successStates.all ? 'success' : ''}`}
                            disabled={clearingStates.all || (cacheSize === 0 && cookiesCount === 0)}
                            onClick={() => handleClearAction('all', () => (window as any).kymera.clearBrowsingData('all'))}
                          >
                            {clearingStates.all ? 'Clearing...' : successStates.all ? '✓ Cleared' : 'Clear all data'}
                          </button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-info">
                          <span className="info-icon">🕶️</span>
                          <div className="info-content">
                            <strong>Private browsing</strong>
                            <p>Use the toolbar's private button to open a private tab. Private tabs use an isolated session and don't save history.</p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'permissions' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Permissions</h2>
                    <p>Control what sites can access on your device</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Site Permissions</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.permissions?.location} onChange={async (e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              const next = { ...s, permissions: { ...p, location: e.target.checked } } as Settings;
                              setS(next);
                              try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">📍 Location Access</span>
                            <span className="toggle-description">Allow sites to access your location</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.permissions?.camera} onChange={async (e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              const next = { ...s, permissions: { ...p, camera: e.target.checked } } as Settings;
                              setS(next);
                              try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                              if (e.target.checked) {
                                try { const stream = await navigator.mediaDevices.getUserMedia({ video: true }); stream.getTracks().forEach(t => t.stop()); } catch {}
                                try { await refreshDevices(); } catch {}
                              }
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">📹 Camera Access</span>
                            <span className="toggle-description">Allow sites to use your camera</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.permissions?.microphone} onChange={async (e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              const next = { ...s, permissions: { ...p, microphone: e.target.checked } } as Settings;
                              setS(next);
                              try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                              if (e.target.checked) {
                                try { const stream = await navigator.mediaDevices.getUserMedia({ audio: true }); stream.getTracks().forEach(t => t.stop()); } catch {}
                                try { await refreshDevices(); } catch {}
                              }
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">🎤 Microphone Access</span>
                            <span className="toggle-description">Allow sites to use your microphone</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.permissions?.notifications} onChange={(e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              setS({ ...s, permissions: { ...p, notifications: e.target.checked } });
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">🔔 Notifications</span>
                            <span className="toggle-description">Allow sites to show notifications</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'media' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Audio & Video</h2>
                    <p>Configure media devices and playback settings</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Playback Settings</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Autoplay policy</label>
                        <select
                          className="setting-input"
                          value={s.media?.autoplay || 'limit'}
                          onChange={async (e) => {
                            const autoplay = e.target.value as 'allow' | 'limit' | 'block';
                            setS({ ...s, media: { ...(s.media||{}), autoplay } });
                            try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), autoplay } }); } catch {}
                            try { window.postMessage({ __kymera: true, type: 'media:policy', autoplay }, '*'); } catch {}
                          }}
                        >
                          <option value="allow">Allow autoplay</option>
                          <option value="limit">Allow only with user gesture</option>
                          <option value="block">Block autoplay</option>
                        </select>
                        <p className="setting-help">Control when media can play automatically</p>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={!!s.media?.muteByDefault}
                              onChange={async (e) => {
                                const muteByDefault = e.target.checked;
                                setS({ ...s, media: { ...(s.media||{}), muteByDefault } });
                                try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), muteByDefault } }); } catch {}
                                try { window.postMessage({ __kymera: true, type: 'media:muteDefault', muteByDefault }, '*'); } catch {}
                              }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Start tabs muted</span>
                            <span className="toggle-description">New tabs will be muted by default</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Device Preferences</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">🎤 Microphone</label>
                        <div className="setting-row">
                          <select className="setting-input" value={s.media?.preferredMicId || ''}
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
                          <button className="setting-button secondary" onClick={refreshDevices}>Refresh</button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">📹 Camera</label>
                        <div className="setting-row">
                          <select className="setting-input" value={s.media?.preferredCamId || ''}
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
                          <button className="setting-button secondary" onClick={refreshDevices}>Refresh</button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">🔊 Speakers</label>
                        <div className="setting-row">
                          <select className="setting-input" value={s.media?.preferredSpeakerId || ''}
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
                          <button className="setting-button secondary" onClick={refreshDevices}>Refresh</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Device Testing</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Test your devices</label>
                        <div className="test-buttons">
                          <button className="setting-button" onClick={async () => {
                            try { await navigator.mediaDevices.getUserMedia({ audio: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch {}
                          }}>Test Microphone</button>
                          <button className="setting-button" onClick={async () => {
                            try { await navigator.mediaDevices.getUserMedia({ video: true }).then(s => s.getTracks().forEach(t => t.stop())); } catch {}
                          }}>Test Camera</button>
                          <button className="setting-button" onClick={async () => {
                            try {
                              const a = new Audio();
                              a.src = 'data:audio/mp3;base64,//uQZAAAAAAAAAAAAAAAAAAAA';
                              a.play().catch(()=>{});
                              setTimeout(() => { try { a.pause(); a.src=''; } catch {} }, 1000);
                            } catch {}
                          }}>Test Speakers</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'web3' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Web3 & Blockchain</h2>
                    <p>Connect to Web3 wallets and manage blockchain settings</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Wallet Connection</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">WalletConnect Project ID</label>
                        <input 
                          className="setting-input" 
                          value={s.web3?.walletConnectProjectId || ''} 
                          onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), walletConnectProjectId: e.target.value } })} 
                          placeholder="wc_project_id" 
                        />
                        <p className="setting-help">Get your Project ID from WalletConnect Cloud</p>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">Supported Networks</label>
                        <input 
                          className="setting-input" 
                          value={(s.web3?.chains||[]).join(',')} 
                          onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), chains: e.target.value.split(',').map(v=>parseInt(v.trim(),10)).filter(n=>!isNaN(n)) } })} 
                          placeholder="1,137,8453" 
                        />
                        <p className="setting-help">Comma-separated chain IDs (1=Ethereum, 137=Polygon, 8453=Base)</p>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">Connection Status</label>
                        <div className="wallet-status">
                          <div className={`status-indicator ${web3Status?.connected ? 'connected' : 'disconnected'}`}>
                            <span className="status-dot"></span>
                            <span className="status-text">
                              {web3Status?.connected ? 'Connected' : 'Disconnected'}
                            </span>
                          </div>
                          {web3Status?.connected && (
                            <div className="wallet-details">
                              {web3Status.accounts?.[0] && (
                                <span className="wallet-address">{web3Status.accounts[0].slice(0,6)}...{web3Status.accounts[0].slice(-4)}</span>
                              )}
                              {web3Status.chainId && (
                                <span className="wallet-chain">Chain {web3Status.chainId}</span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="wallet-actions">
                          <button
                            className={`setting-button primary ${web3Status?.connected ? 'connected' : ''}`}
                            onClick={() => onConnectWallet?.()}
                            disabled={!s.web3?.walletConnectProjectId}
                          >
                            {web3Status?.connected ? 'Reconnect' : 'Connect Wallet'}
                          </button>
                          {web3Status?.connected && (
                            <button className="setting-button secondary" onClick={() => onDisconnectWallet?.()}>
                              Disconnect
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Quick Connect</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Popular Wallets</label>
                        <div className="quick-connect-grid">
                          {[
                            { key: 'metamask', label: 'MetaMask', icon: '🦊' },
                            { key: 'coinbase', label: 'Coinbase', icon: '🔵' },
                            { key: 'rainbow', label: 'Rainbow', icon: '🌈' },
                            { key: 'trust', label: 'Trust Wallet', icon: '🛡️' },
                            { key: 'ledger', label: 'Ledger Live', icon: '🔐' },
                          ].map(w => (
                            <button 
                              key={w.key} 
                              className="wallet-button" 
                              disabled={!s.web3?.walletConnectProjectId} 
                              onClick={() => { 
                                setS({ ...s, web3: { ...(s.web3||{}), preferredWallet: w.key } }); 
                                onConnectWallet?.(w.key); 
                              }}
                            >
                              <span className="wallet-icon">{w.icon}</span>
                              <span className="wallet-name">{w.label}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'downloads' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Downloads</h2>
                    <p>Manage download location and settings</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Download Location</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Default download folder</label>
                        <div className="setting-row">
                          <input 
                            className="setting-input" 
                            value={s.downloadsDir || ''} 
                            placeholder="Downloads folder" 
                            readOnly 
                          />
                          <button 
                            className="setting-button" 
                            onClick={async () => { 
                              const dir = await (window as any).kymera.pickDownloadsDir(); 
                              if (dir) setS({ ...s, downloadsDir: dir }); 
                            }}
                          >
                            Change
                          </button>
                          {s.downloadsDir && (
                            <button 
                              className="setting-button secondary" 
                              onClick={() => (window as any).kymera.openPath(s.downloadsDir!)}
                            >
                              Open Folder
                            </button>
                          )}
                        </div>
                        <p className="setting-help">Choose where downloaded files are saved</p>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'history' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>History & Data</h2>
                    <p>Manage your browsing history and stored data</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>Browsing History</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input type="checkbox" checked={s.historyEnabled !== false} onChange={(e) => setS({ ...s, historyEnabled: e.target.checked })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">Save browsing history</span>
                            <span className="toggle-description">Remember pages you visit for suggestions and history</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>Clear History</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Time range to clear</label>
                        <div className="clear-options">
                          <div className="clear-checkboxes">
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clear7} onChange={(e) => { setClear7(e.target.checked); if (e.target.checked) { setClear30(false); setClearAll(false); } }} />
                              <span className="radio-label">Last 7 days</span>
                            </label>
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clear30} onChange={(e) => { setClear30(e.target.checked); if (e.target.checked) { setClear7(false); setClearAll(false); } }} />
                              <span className="radio-label">Last 30 days</span>
                            </label>
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clearAll} onChange={(e) => { setClearAll(e.target.checked); if (e.target.checked) { setClear7(false); setClear30(false); } }} />
                              <span className="radio-label">All history</span>
                            </label>
                          </div>
                          <button
                            className="setting-button danger"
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
                            Clear Selected History
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'updates' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>Updates</h2>
                    <p>Keep Kymera Browser up to date with the latest features</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>App Version</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">Current version</label>
                        <div className="version-info">
                          <span className="version-number">{version || '—'}</span>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">Update status</label>
                        <div className="update-status">
                          <button
                            className={`setting-button primary ${checkingUpdate ? 'loading' : ''}`}
                            disabled={checkingUpdate}
                            onClick={async () => { 
                              setCheckingUpdate(true); 
                              try { await (window as any).kymera.updates?.check?.(); } finally { /* event-driven */ } 
                            }}
                          >
                            {checkingUpdate ? 'Checking for updates...' : 'Check for updates'}
                          </button>
                          {updateAvailable && !downloaded && (
                            <div className="update-progress">
                              <span>Update available. Downloading... {progress ? `${progress.toFixed(0)}%` : ''}</span>
                              <div className="progress-bar">
                                <div className="progress-fill" style={{ width: `${progress}%` }}></div>
                              </div>
                            </div>
                          )}
                          {downloaded && (
                            <button 
                              className="setting-button success" 
                              onClick={() => (window as any).kymera.updates?.quitAndInstall?.()}
                            >
                              Restart to update
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>

            <div className="settings-footer">
              <div className="footer-actions">
                <button 
                  className={`setting-button secondary ${resetting ? 'loading' : ''} ${resetSuccess ? 'success' : ''}`}
                  disabled={resetting || saving}
                  onClick={handleReset}
                >
                  {resetting ? 'Resetting...' : resetSuccess ? '✓ Reset' : 'Reset All Settings'}
                </button>
                <button 
                  className={`setting-button primary ${saving ? 'loading' : ''} ${saveSuccess ? 'success' : ''}`}
                  disabled={saving || resetting}
                  onClick={save}
                >
                  {saving ? 'Saving...' : saveSuccess ? '✓ Saved' : 'Save Settings'}
                </button>
              </div>
            </div>
          </main>
        </div>
      )}
    </div>
  );
};
