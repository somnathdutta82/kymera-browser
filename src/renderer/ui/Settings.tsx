import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { mapToResourceLang, setupI18n } from '../i18n';

type Settings = {
  searchEngine: string;
  homepage: string;
  theme: 'system' | 'light' | 'dark';
  language?: string; // 'system' | BCP47 code, e.g., 'en-US'
  languageConfirmed?: boolean;
  doNotTrack: boolean;
  security?: { httpsOnly: boolean; allowInsecureLocalhost: boolean; allowCertBypass: boolean; blockPopups: boolean };
  web3?: { walletConnectProjectId?: string; chains?: number[]; preferredWallet?: string };
  media?: { autoplay?: 'allow' | 'limit' | 'block'; muteByDefault?: boolean; preferredMicId?: string; preferredCamId?: string; preferredSpeakerId?: string; rememberDecisions?: boolean };
  startup?: { mode: 'home' | 'restore' | 'custom'; urls?: string[] };
  zoom?: number;
  downloadsDir?: string;
  permissions?: { location: boolean; camera: boolean; microphone: boolean; notifications: boolean; bluetooth?: boolean; speakerSelection?: boolean };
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
  const { t, i18n } = useTranslation();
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

  // Device testing modal state and refs
  const [testModal, setTestModal] = useState<null | { type: 'mic' | 'cam' | 'spk' }>(null);
  const micLevelRef = useRef(0);
  const [micLevel, setMicLevel] = useState(0);
  const [testError, setTestError] = useState<string | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const micFillRef = useRef<HTMLDivElement | null>(null);
  const playBeepOnce = async () => {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      audioCtxRef.current = ctx;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const dest = ctx.createMediaStreamDestination();
      osc.type = 'sine';
      osc.frequency.value = 880; // A5
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(dest);
      const el = new Audio();
      try {
        if (s.permissions?.speakerSelection && typeof (el as any).setSinkId === 'function' && s.media?.preferredSpeakerId) {
          await (el as any).setSinkId(s.media.preferredSpeakerId);
        }
      } catch {}
      (el as any).srcObject = dest.stream as any;
      await el.play();
      window.postMessage({ type: 'audio:play', source: 'device-test' }, '*');
      osc.start();
      setTimeout(async () => {
        try { osc.stop(); } catch {}
        try { el.pause(); (el as any).srcObject = null; } catch {}
        try { await ctx.close(); } catch {}
        audioCtxRef.current = null;
        window.postMessage({ type: 'audio:stop', source: 'device-test' }, '*');
      }, 600);
    } catch (e) {
      setTestError(t('Playback was blocked. Click Play to try again.') || 'Playback was blocked. Click Play to try again.');
    }
  };

  const closeTestModal = () => {
    try {
      camStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      camStreamRef.current = null;
    } catch {}
    try {
      micStreamRef.current?.getTracks?.().forEach((t) => t.stop());
      micStreamRef.current = null;
    } catch {}
    try {
      audioCtxRef.current?.close?.();
      audioCtxRef.current = null;
    } catch {}
    setMicLevel(0);
    setTestError(null);
    setTestModal(null);
  };

  const savePermissions = async (nextPerms: Partial<NonNullable<Settings['permissions']>>) => {
    const merged = { ...(s.permissions || {}), ...nextPerms } as NonNullable<Settings['permissions']>;
    const next = { ...s, permissions: merged } as Settings;
    setS(next);
    try { await (window as any).kymera.saveSettings({ permissions: merged }); } catch {}
    return next;
  };

  // Kick off appropriate test when modal opens and clean up on close
  useEffect(() => {
    // Reflect mic level to width without inline styles in JSX
    try {
      if (micFillRef.current) micFillRef.current.style.width = `${Math.round(micLevel * 100)}%`;
    } catch {}
  }, [micLevel]);

  useEffect(() => {
    let raf = 0;
  if (!testModal) return () => {};
  setTestError(null);
    if (testModal.type === 'mic') {
      (async () => {
        try {
          const constraints: any = { audio: true };
          if (s.media?.preferredMicId) constraints.audio = { deviceId: { exact: s.media.preferredMicId } };
      if (!s.permissions?.microphone) throw new Error('perm:microphone');
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
          micStreamRef.current = stream;
          const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 2048;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const loop = () => {
            try {
              analyser.getByteTimeDomainData(data);
              // Compute RMS
              let sum = 0;
              for (let i = 0; i < data.length; i++) {
                const v = (data[i] - 128) / 128;
                sum += v * v;
              }
              const rms = Math.sqrt(sum / data.length);
              micLevelRef.current = Math.min(1, Math.max(0, rms * 2));
              setMicLevel(micLevelRef.current);
              raf = requestAnimationFrame(loop);
            } catch { /* noop */ }
          };
          raf = requestAnimationFrame(loop);
        } catch (e: any) {
          const msg = String(e && e.message || e || '');
          if (msg.startsWith('perm:microphone')) setTestError(t('Microphone permission is disabled. Enable it below and try again.') || 'Microphone permission is disabled. Enable it below and try again.');
          else setTestError(t('Unable to access microphone. Check system permissions and device selection.') || 'Unable to access microphone. Check system permissions and device selection.');
        }
      })();
    } else if (testModal.type === 'cam') {
      (async () => {
        try {
          const constraints: any = { video: { width: 640, height: 360 } };
          if (s.media?.preferredCamId) constraints.video.deviceId = { exact: s.media.preferredCamId };
          if (!s.permissions?.camera) throw new Error('perm:camera');
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          camStreamRef.current = stream;
          if (videoRef.current) {
            (videoRef.current as any).srcObject = stream;
            try { await videoRef.current.play(); } catch {}
          }
        } catch (e: any) {
          const msg = String(e && e.message || e || '');
          if (msg.startsWith('perm:camera')) setTestError(t('Camera permission is disabled. Enable it below and try again.') || 'Camera permission is disabled. Enable it below and try again.');
          else setTestError(t('Unable to access camera. Check system permissions and device selection.') || 'Unable to access camera. Check system permissions and device selection.');
        }
      })();
    } else if (testModal.type === 'spk') {
      // Try to play automatically; if blocked, user can click Play
      void playBeepOnce();
    }
    return () => {
      try { cancelAnimationFrame(raf); } catch {}
      closeTestModal();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [testModal]);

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
    { id: 'general', title: t('General') || 'General', icon: '⚙️', description: t('Search, startup, and homepage settings') || 'Search, startup, and homepage settings' },
    { id: 'appearance', title: t('Appearance') || 'Appearance', icon: '🎨', description: t('Theme, zoom, and visual preferences') || 'Theme, zoom, and visual preferences' },
    { id: 'passwords', title: t('Passwords') || 'Passwords', icon: '🔑', description: t('Local password manager') || 'Local password manager' },
    { id: 'privacy', title: t('Privacy & Security') || 'Privacy & Security', icon: '🔒', description: t('Privacy controls and security settings') || 'Privacy controls and security settings' },
    { id: 'permissions', title: t('Permissions') || 'Permissions', icon: '🛡️', description: t('Site permissions and access controls') || 'Site permissions and access controls' },
    { id: 'media', title: t('Audio & Video') || 'Audio & Video', icon: '🎵', description: t('Media devices and playback settings') || 'Media devices and playback settings' },
    { id: 'bluetooth', title: t('Bluetooth') || 'Bluetooth', icon: '🟦', description: t('Wireless devices and pairing') || 'Wireless devices and pairing' },
    { id: 'web3', title: t('Web3') || 'Web3', icon: '⛓️', description: t('Wallet connections and blockchain settings') || 'Wallet connections and blockchain settings' },
    { id: 'downloads', title: t('Downloads') || 'Downloads', icon: '📥', description: t('Download location and management') || 'Download location and management' },
    { id: 'history', title: t('History & Data') || 'History & Data', icon: '📚', description: t('Browsing history and data management') || 'Browsing history and data management' },
    { id: 'updates', title: t('Updates') || 'Updates', icon: '🔄', description: t('App version and update settings') || 'App version and update settings' }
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
          <h1 className="settings-title">{t('Settings') || 'Settings'}</h1>
          <p className="settings-subtitle">{t('Customize your Kymera Browser experience') || 'Customize your Kymera Browser experience'}</p>
        </div>
      </div>
      
    {loading ? (
        <div className="settings-loading">
          <div className="loading-spinner"></div>
      <p>{t('Loading settings...') || 'Loading settings...'}</p>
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
                    <h2>{t('General Settings') || 'General Settings'}</h2>
                    <p>{t('Configure search engine, startup behavior, and homepage') || 'Configure search engine, startup behavior, and homepage'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Search Engine') || 'Search Engine'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Default search engine') || 'Default search engine'}</label>
                        <select className="setting-input" aria-label="Default search engine" value={engineChoice} onChange={(e) => setEngineByName(e.target.value)}>
                          {ENGINES.map(e => <option key={e.name} value={e.name}>{e.name}</option>)}
                        </select>
                      </div>
                      {engineChoice === 'Custom' && (
                        <div className="setting-item">
                          <label className="setting-label">{t('Custom search URL') || 'Custom search URL'}</label>
                          <input 
                            className="setting-input" 
                            value={s.searchEngine} 
                            onChange={(e) => setCustomEngine(e.target.value)} 
                            placeholder={t('custom.search.placeholder') || 'https://example.com/?q=%s'} 
                          />
                          <p className="setting-help">{t('Use %s as placeholder for search terms') || 'Use %s as placeholder for search terms'}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Startup Behavior') || 'Startup Behavior'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('When Kymera starts') || 'When Kymera starts'}</label>
                        <select 
                          aria-label="Startup mode"
                          className="setting-input" 
                          value={s.startup?.mode || 'home'} 
                          onChange={(e) => setS({ ...s, startup: { ...(s.startup||{ urls: [] }), mode: e.target.value as any } })}
                        >
                          <option value="home">{t('Open the homepage') || 'Open the homepage'}</option>
                          <option value="restore">{t('Continue where you left off') || 'Continue where you left off'}</option>
                          <option value="custom">{t('Open a specific set of pages') || 'Open a specific set of pages'}</option>
                        </select>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">{t('Homepage') || 'Homepage'}</label>
                        <input 
                          className="setting-input" 
                          value={s.homepage} 
                          onChange={(e) => setS({ ...s, homepage: e.target.value })} 
                          placeholder={t('kymera://home or https://...') || 'kymera://home or https://...'} 
                        />
                      </div>
                      {s.startup?.mode === 'custom' && (
                        <div className="setting-item">
                          <label className="setting-label">{t('Startup pages') || 'Startup pages'}</label>
                          <input 
                            className="setting-input" 
                            value={(s.startup?.urls||[]).join(', ')} 
                            onChange={(e) => setS({ ...s, startup: { mode: 'custom', urls: e.target.value.split(',').map(v=>v.trim()).filter(Boolean) } })} 
                            placeholder={t('https://..., https://...') || 'https://..., https://...'} 
                          />
                          <p className="setting-help">{t('Separate multiple URLs with commas') || 'Separate multiple URLs with commas'}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'bluetooth' && (
                <section className="settings-section">
                  <div className="section-header">
                    <div className="section-header-content">
                      <div className="section-icon">
                        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                          <path d="M12 2L16 6L13 9L16 12L12 16V22L8 18L11 15L8 12L12 8V2Z" fill="currentColor"/>
                          <path d="M8 8L16 16M16 8L8 16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
                        </svg>
                      </div>
                      <div className="section-header-text">
                        <h2>{t('Bluetooth') || 'Bluetooth'}</h2>
                        <p>{t('Manage wireless device access and pairing') || 'Manage wireless device access and pairing'}</p>
                      </div>
                    </div>
                  </div>

                  <div className="bluetooth-container">
                    <div className="bluetooth-permissions-card">
                      <div className="card-header">
                        <h3>{t('Permissions') || 'Permissions'}</h3>
                        <div className="status-indicator">
                          {(s.permissions?.bluetooth || s.permissions?.speakerSelection) ? (
                            <div className="status-badge enabled">
                              <div className="status-dot"></div>
                              <span>Active</span>
                            </div>
                          ) : (
                            <div className="status-badge disabled">
                              <div className="status-dot"></div>
                              <span>Disabled</span>
                            </div>
                          )}
                        </div>
                      </div>
                      
                      <div className="permission-toggles">
                        <div className="permission-toggle">
                          <div className="permission-info">
                            <div className="permission-icon">
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M12 2L15 5L10.5 9.5L12 11L15 8L18 11V2H15L12 5V2Z" fill="currentColor"/>
                                <path d="M12 22L15 19L10.5 14.5L12 13L15 16L18 13V22H15L12 19V22Z" fill="currentColor"/>
                              </svg>
                            </div>
                            <div className="permission-details">
                              <label className="permission-title">{t('Allow Web Bluetooth') || 'Allow Web Bluetooth'}</label>
                              <p className="permission-description">{t('Enable sites to scan and connect to nearby Bluetooth devices when you approve') || 'Enable sites to scan and connect to nearby Bluetooth devices when you approve'}</p>
                            </div>
                          </div>
                          <div className="modern-toggle">
                            <input
                              id="bluetooth-toggle"
                              type="checkbox"
                              aria-label="Allow Web Bluetooth"
                              checked={!!s.permissions?.bluetooth}
                              onChange={async (e) => {
                                const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false } as any;
                                const next = { ...s, permissions: { ...p, bluetooth: e.target.checked } } as Settings;
                                setS(next);
                                try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                              }}
                            />
                            <label htmlFor="bluetooth-toggle" className="toggle-slider"></label>
                          </div>
                        </div>
                        
                        <div className="permission-toggle">
                          <div className="permission-info">
                            <div className="permission-icon">
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M3 9V15H7L12 20V4L7 9H3Z" fill="currentColor"/>
                                <path d="M16.5 12C16.5 10.23 15.48 8.71 14 7.97V16.02C15.48 15.29 16.5 13.77 16.5 12Z" fill="currentColor"/>
                                <path d="M14 3.23V5.29C16.89 6.15 19 8.83 19 12C19 15.17 16.89 17.85 14 18.71V20.77C18.01 19.86 21 16.28 21 12C21 7.72 18.01 4.14 14 3.23Z" fill="currentColor"/>
                              </svg>
                            </div>
                            <div className="permission-details">
                              <label className="permission-title">{t('Allow speaker selection') || 'Allow speaker selection'}</label>
                              <p className="permission-description">{t('Allow sites to select audio output devices (e.g., Bluetooth speakers/headsets)') || 'Allow sites to select audio output devices (e.g., Bluetooth speakers/headsets)'}</p>
                            </div>
                          </div>
                          <div className="modern-toggle">
                            <input
                              id="speaker-toggle"
                              type="checkbox"
                              aria-label="Allow speaker selection"
                              checked={!!s.permissions?.speakerSelection}
                              onChange={async (e) => {
                                const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false } as any;
                                const next = { ...s, permissions: { ...p, speakerSelection: e.target.checked } } as Settings;
                                setS(next);
                                try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                              }}
                            />
                            <label htmlFor="speaker-toggle" className="toggle-slider"></label>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="bluetooth-test-card">
                      <div className="card-header">
                        <h3>{t('Quick Test') || 'Quick Test'}</h3>
                        <div className="test-info">
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
                            <path d="M12 6V12L16 14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                          <span>Test your Bluetooth features</span>
                        </div>
                      </div>
                      
                      <div className="test-actions">
                        <button 
                          className="test-button primary"
                          onClick={async () => {
                            try {
                              const navAny = navigator as any;
                              if (!navAny?.bluetooth?.requestDevice) {
                                alert(t('Web Bluetooth not supported in this context') || 'Web Bluetooth not supported in this context');
                                return;
                              }
                              await navAny.bluetooth.requestDevice({ acceptAllDevices: true });
                            } catch (e:any) {
                              console.warn('BT request error', e?.message || e);
                            }
                          }}
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <circle cx="11" cy="11" r="8" stroke="currentColor" strokeWidth="2"/>
                            <path d="M21 21L16.65 16.65" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                          <span>{t('Scan for devices') || 'Scan for devices'}</span>
                        </button>
                        
                        <button 
                          className="test-button secondary"
                          onClick={async () => {
                            try {
                              const el = new Audio();
                              const anyEl: any = el as any;
                              if (typeof anyEl.setSinkId === 'function') {
                                await anyEl.setSinkId('default');
                                alert(t('Speaker selection supported') || 'Speaker selection supported');
                              } else {
                                alert(t('Speaker selection not supported on this platform') || 'Speaker selection not supported on this platform');
                              }
                            } catch (e:any) {
                              console.warn('speaker test error', e?.message || e);
                            }
                          }}
                        >
                          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M3 9V15H7L12 20V4L7 9H3Z" fill="currentColor"/>
                            <path d="M16.5 12C16.5 10.23 15.48 8.71 14 7.97V16.02C15.48 15.29 16.5 13.77 16.5 12Z" fill="currentColor"/>
                          </svg>
                          <span>{t('Test speaker selection') || 'Test speaker selection'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              )}

      {activeSection === 'appearance' && (
                <section className="settings-section">
                  <div className="section-header">
        <h2>{t('Appearance') || 'Appearance'}</h2>
        <p>{t('Customize the look and feel of your browser') || 'Customize the look and feel of your browser'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Language') || 'Language'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('App language') || 'App language'}</label>
                        <select 
                          aria-label="Language"
                          className="setting-input"
                          value={s.language || 'system'}
                          onChange={async (e) => {
                            const language = e.target.value;
                            setS({ ...s, language });
                            try { await (window as any).kymera.saveSettings({ language }); } catch {}
                            try {
                              const loc = language === 'system' ? (navigator.language || 'en-US') : language;
                              const target = mapToResourceLang(loc || 'en-US');
                              await setupI18n(target); // ensures bundle loaded then triggers languageChanged
                              window.postMessage({ __kymera: true, type: 'i18n:changed', language }, '*');
                            } catch { /* noop */ }
                          }}
                        >
                          <option value="system">{t('System') || 'System'}</option>
                          <option value="en-US">{t('English') || 'English'}</option>
                          <option value="es-ES">{t('Spanish') || 'Español'}</option>
                          <option value="fr-FR">{t('French') || 'Français'}</option>
                          <option value="de-DE">{t('German') || 'Deutsch'}</option>
                          <option value="pt-BR">{t('Portuguese (Brazil)') || 'Português (Brasil)'}</option>
                          <option value="it-IT">{t('Italian') || 'Italiano'}</option>
                          <option value="tr-TR">{t('Turkish') || 'Türkçe'}</option>
                          <option value="nl-NL">{t('Dutch') || 'Nederlands'}</option>
                          <option value="pl-PL">{t('Polish') || 'Polski'}</option>
                          <option value="ru-RU">{t('Russian') || 'Русский'}</option>
                          <option value="ja-JP">{t('Japanese') || '日本語'}</option>
                          <option value="zh-CN">{t('Chinese (Simplified)') || '中文（简体）'}</option>
                          <option value="zh-TW">{t('Chinese (Traditional)') || '中文（繁體）'}</option>
                          <option value="ko-KR">{t('Korean') || '한국어'}</option>
                          <option value="hi-IN">{t('Hindi') || 'हिन्दी'}</option>
                          <option value="bn-BD">{t('Bengali') || 'বাংলা'}</option>
                          <option value="vi-VN">{t('Vietnamese') || 'Tiếng Việt'}</option>
                          <option value="th-TH">{t('Thai') || 'ไทย'}</option>
                          <option value="id-ID">{t('Indonesian') || 'Indonesia'}</option>
                          <option value="ro-RO">{t('Romanian') || 'Română'}</option>
                        </select>
                        <p className="setting-help">{t('Changes the language of the interface') || 'Changes the language of the interface'}</p>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Theme') || 'Theme'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Color theme') || 'Color theme'}</label>
                        <select 
                          aria-label="Theme"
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
                          <option value="system">{t('System') || 'System'}</option>
                          <option value="light">{t('Light') || 'Light'}</option>
                          <option value="dark">{t('Dark') || 'Dark'}</option>
                        </select>
                        <p className="setting-help">{t('Choose how Kymera Browser looks') || 'Choose how Kymera Browser looks'}</p>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Page Zoom') || 'Page Zoom'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Default zoom level') || 'Default zoom level'}</label>
                        <div className="setting-row">
                          <select
                            aria-label={t('Default zoom level') || 'Default zoom level'}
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
                            {t('Reset') || 'Reset'}
                          </button>
                        </div>
                        <p className="setting-help">{t('Changes the default zoom level for new pages') || 'Changes the default zoom level for new pages'}</p>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'passwords' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>{t('Passwords') || 'Passwords'}</h2>
                    <p>{t("Use a local, encrypted vault to save and autofill passwords. Your data never leaves this device.") || 'Use a local, encrypted vault to save and autofill passwords. Your data never leaves this device.'}</p>
                  </div>
                  <VaultSettingsCard />
                </section>
              )}

              {activeSection === 'privacy' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>{t('Privacy & Security') || 'Privacy & Security'}</h2>
                    <p>{t('Control your privacy and security settings') || 'Control your privacy and security settings'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Privacy Controls') || 'Privacy Controls'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Do Not Track" type="checkbox" checked={!!s.doNotTrack} onChange={(e) => setS({ ...s, doNotTrack: e.target.checked })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('Do Not Track') || 'Do Not Track'}</span>
                            <span className="toggle-description">{t('Send a "Do Not Track" request with your browsing traffic') || 'Send a "Do Not Track" request with your browsing traffic'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Security Settings') || 'Security Settings'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="HTTPS-Only Mode" type="checkbox" checked={!!s.security?.httpsOnly} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), httpsOnly: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('HTTPS-Only Mode') || 'HTTPS-Only Mode'}</span>
                            <span className="toggle-description">{t('Block insecure HTTP connections') || 'Block insecure HTTP connections'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Block Pop-ups" type="checkbox" checked={s.security?.blockPopups !== false} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), blockPopups: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('Block Pop-ups') || 'Block Pop-ups'}</span>
                            <span className="toggle-description">{t('Prevent sites from opening unwanted pop-up windows') || 'Prevent sites from opening unwanted pop-up windows'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Allow Insecure Localhost" type="checkbox" checked={!!s.security?.allowInsecureLocalhost} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowInsecureLocalhost: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('Allow Insecure Localhost') || 'Allow Insecure Localhost'}</span>
                            <span className="toggle-description">{t('Allow insecure certificates for localhost development') || 'Allow insecure certificates for localhost development'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Manual Certificate Bypass" type="checkbox" checked={!!s.security?.allowCertBypass} onChange={(e) => setS({ ...s, security: { ...(s.security ?? { httpsOnly:false, allowInsecureLocalhost:true, allowCertBypass:false, blockPopups:true }), allowCertBypass: e.target.checked } })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('Manual Certificate Bypass') || 'Manual Certificate Bypass'}</span>
                            <span className="toggle-description">{t('Allow manual certificate bypass (per host)') || 'Allow manual certificate bypass (per host)'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Clear Browsing Data') || 'Clear Browsing Data'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Clear cached files and cookies') || 'Clear cached files and cookies'}</label>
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
                            {clearingStates.storage ? (t('Clearing...') || 'Clearing...') : successStates.storage ? (t('✓ Cleared') || '✓ Cleared') : (t('Clear site storage') || 'Clear site storage')}
                          </button>
                          <button 
                            className={`setting-button danger ${clearingStates.all ? 'loading' : ''} ${successStates.all ? 'success' : ''}`}
                            disabled={clearingStates.all || (cacheSize === 0 && cookiesCount === 0)}
                            onClick={() => handleClearAction('all', () => (window as any).kymera.clearBrowsingData('all'))}
                          >
          {clearingStates.all ? (t('Clearing...') || 'Clearing...') : successStates.all ? (t('✓ Cleared') || '✓ Cleared') : (t('Clear all data') || 'Clear all data')}
                          </button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-info">
                          <span className="info-icon">🕶️</span>
                          <div className="info-content">
          <strong>{t('Private browsing') || 'Private browsing'}</strong>
          <p>{t("Use the toolbar's private button to open a private tab. Private tabs use an isolated session and don't save history.") || "Use the toolbar's private button to open a private tab. Private tabs use an isolated session and don't save history."}</p>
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
        <h2>{t('Permissions') || 'Permissions'}</h2>
        <p>{t('Control what sites can access on your device') || 'Control what sites can access on your device'}</p>
                  </div>
                  
                  <div className="settings-card">
        <h3>{t('Site Permissions') || 'Site Permissions'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Location Access" type="checkbox" checked={!!s.permissions?.location} onChange={async (e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              const next = { ...s, permissions: { ...p, location: e.target.checked } } as Settings;
                              setS(next);
                              try { await (window as any).kymera.saveSettings({ permissions: next.permissions }); } catch {}
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">📍 {t('Location Access') || 'Location Access'}</span>
                            <span className="toggle-description">{t('Allow sites to access your location') || 'Allow sites to access your location'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Camera Access" type="checkbox" checked={!!s.permissions?.camera} onChange={async (e) => {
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
                            <span className="toggle-title">📹 {t('Camera Access') || 'Camera Access'}</span>
                            <span className="toggle-description">{t('Allow sites to use your camera') || 'Allow sites to use your camera'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Microphone Access" type="checkbox" checked={!!s.permissions?.microphone} onChange={async (e) => {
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
                            <span className="toggle-title">🎤 {t('Microphone Access') || 'Microphone Access'}</span>
                            <span className="toggle-description">{t('Allow sites to use your microphone') || 'Allow sites to use your microphone'}</span>
                          </div>
                        </div>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Notifications" type="checkbox" checked={!!s.permissions?.notifications} onChange={(e) => {
                              const p = s.permissions || { location:false, camera:false, microphone:false, notifications:false };
                              setS({ ...s, permissions: { ...p, notifications: e.target.checked } });
                            }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">🔔 {t('Notifications') || 'Notifications'}</span>
                            <span className="toggle-description">{t('Allow sites to show notifications') || 'Allow sites to show notifications'}</span>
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
                    <h2>{t('Audio & Video') || 'Audio & Video'}</h2>
                    <p>{t('Media devices and playback settings') || 'Media devices and playback settings'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Playback Settings') || 'Playback Settings'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Autoplay policy') || 'Autoplay policy'}</label>
                        <select
                          aria-label={t('Autoplay policy') || 'Autoplay policy'}
                          className="setting-input"
                          value={s.media?.autoplay || 'limit'}
                          onChange={async (e) => {
                            const autoplay = e.target.value as 'allow' | 'limit' | 'block';
                            setS({ ...s, media: { ...(s.media||{}), autoplay } });
                            try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), autoplay } }); } catch {}
                            try { window.postMessage({ __kymera: true, type: 'media:policy', autoplay }, '*'); } catch {}
                          }}
                        >
                          <option value="allow">{t('Allow autoplay') || 'Allow autoplay'}</option>
                          <option value="limit">{t('Allow only with user gesture') || 'Allow only with user gesture'}</option>
                          <option value="block">{t('Block autoplay') || 'Block autoplay'}</option>
                        </select>
                        <p className="setting-help">{t('Control when media can play automatically') || 'Control when media can play automatically'}</p>
                      </div>
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Start tabs muted" type="checkbox" checked={!!s.media?.muteByDefault}
                              onChange={async (e) => {
                                const muteByDefault = e.target.checked;
                                setS({ ...s, media: { ...(s.media||{}), muteByDefault } });
                                try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), muteByDefault } }); } catch {}
                                try { window.postMessage({ __kymera: true, type: 'media:muteDefault', muteByDefault }, '*'); } catch {}
                              }} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
                            <span className="toggle-title">{t('Start tabs muted') || 'Start tabs muted'}</span>
                            <span className="toggle-description">{t('New tabs will be muted by default') || 'New tabs will be muted by default'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Device Preferences') || 'Device Preferences'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">🎤 {t('Microphone') || 'Microphone'}</label>
                        <div className="setting-row">
                          <select aria-label={t('Preferred Microphone') || 'Preferred Microphone'} className="setting-input" value={s.media?.preferredMicId || ''}
                            onChange={async (e) => {
                              const preferredMicId = e.target.value;
                              setS({ ...s, media: { ...(s.media||{}), preferredMicId } });
                              try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredMicId } }); } catch {}
                              try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'mic', id: preferredMicId }, '*'); } catch {}
                            }}
                          >
                            <option value="">{t('System default') || 'System default'}</option>
                            {micDevices.map(d => (
                              <option key={d.deviceId} value={d.deviceId}>{d.label || `Mic ${d.deviceId.slice(0,6)}…`}</option>
                            ))}
                          </select>
                          <button className="setting-button secondary" onClick={refreshDevices}>{t('Refresh') || 'Refresh'}</button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">📹 {t('Camera') || 'Camera'}</label>
                        <div className="setting-row">
                          <select aria-label={t('Preferred Camera') || 'Preferred Camera'} className="setting-input" value={s.media?.preferredCamId || ''}
                            onChange={async (e) => {
                              const preferredCamId = e.target.value;
                              setS({ ...s, media: { ...(s.media||{}), preferredCamId } });
                              try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredCamId } }); } catch {}
                              try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'cam', id: preferredCamId }, '*'); } catch {}
                            }}
                          >
                            <option value="">{t('System default') || 'System default'}</option>
                            {camDevices.map(d => (
                              <option key={d.deviceId} value={d.deviceId}>{d.label || `Cam ${d.deviceId.slice(0,6)}…`}</option>
                            ))}
                          </select>
                          <button className="setting-button secondary" onClick={refreshDevices}>{t('Refresh') || 'Refresh'}</button>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">🔊 {t('Speakers') || 'Speakers'}</label>
                        <div className="setting-row">
                          <select aria-label={t('Preferred Speakers') || 'Preferred Speakers'} className="setting-input" value={s.media?.preferredSpeakerId || ''}
                            onChange={async (e) => {
                              const preferredSpeakerId = e.target.value;
                              setS({ ...s, media: { ...(s.media||{}), preferredSpeakerId } });
                              try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredSpeakerId } }); } catch {}
                              try { window.postMessage({ __kymera: true, type: 'media:preferred', device: 'spk', id: preferredSpeakerId }, '*'); } catch {}
                            }}
                          >
                            <option value="">{t('System default') || 'System default'}</option>
                            {spkDevices.map(d => (
                              <option key={d.deviceId} value={d.deviceId}>{d.label || `Speaker ${d.deviceId.slice(0,6)}…`}</option>
                            ))}
                          </select>
                          <button className="setting-button secondary" onClick={refreshDevices}>{t('Refresh') || 'Refresh'}</button>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Device Testing') || 'Device Testing'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Test your devices') || 'Test your devices'}</label>
                        <div className="test-buttons">
                          <button className="setting-button" onClick={() => setTestModal({ type: 'mic' })}>{t('Test Microphone') || 'Test Microphone'}</button>
                          <button className="setting-button" onClick={() => setTestModal({ type: 'cam' })}>{t('Test Camera') || 'Test Camera'}</button>
                          <button className="setting-button" onClick={() => setTestModal({ type: 'spk' })}>{t('Test Speakers') || 'Test Speakers'}</button>
                        </div>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'web3' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>{t('Web3 & Blockchain') || 'Web3 & Blockchain'}</h2>
                    <p>{t('Connect to Web3 wallets and manage blockchain settings') || 'Connect to Web3 wallets and manage blockchain settings'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Wallet Connection') || 'Wallet Connection'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('WalletConnect Project ID') || 'WalletConnect Project ID'}</label>
                        <input 
                          className="setting-input" 
                          value={s.web3?.walletConnectProjectId || ''} 
                          onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), walletConnectProjectId: e.target.value } })} 
                          placeholder="wc_project_id" 
                        />
                        <p className="setting-help">{t('Get your Project ID from WalletConnect Cloud') || 'Get your Project ID from WalletConnect Cloud'}</p>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">{t('Supported Networks') || 'Supported Networks'}</label>
                        <input 
                          className="setting-input" 
                          value={(s.web3?.chains||[]).join(',')} 
                          onChange={(e) => setS({ ...s, web3: { ...(s.web3||{}), chains: e.target.value.split(',').map(v=>parseInt(v.trim(),10)).filter(n=>!isNaN(n)) } })} 
                          placeholder="1,137,8453" 
                        />
                        <p className="setting-help">{t('Comma-separated chain IDs (1=Ethereum, 137=Polygon, 8453=Base)') || 'Comma-separated chain IDs (1=Ethereum, 137=Polygon, 8453=Base)'}</p>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">{t('Connection Status') || 'Connection Status'}</label>
                        <div className="wallet-status">
                          <div className={`status-indicator ${web3Status?.connected ? 'connected' : 'disconnected'}`}>
                            <span className="status-dot"></span>
                            <span className="status-text">
                              {web3Status?.connected ? (t('Connected') || 'Connected') : (t('Disconnected') || 'Disconnected')}
                            </span>
                          </div>
                          {web3Status?.connected && (
                            <div className="wallet-details">
                              {web3Status.accounts?.[0] && (
                                <span className="wallet-address">{web3Status.accounts[0].slice(0,6)}...{web3Status.accounts[0].slice(-4)}</span>
                              )}
                              {web3Status.chainId && (
                                <span className="wallet-chain">{t('Chain') || 'Chain'} {web3Status.chainId}</span>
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
                            {web3Status?.connected ? (t('Reconnect') || 'Reconnect') : (t('Connect Wallet') || 'Connect Wallet')}
                          </button>
                          {web3Status?.connected && (
                            <button className="setting-button secondary" onClick={() => onDisconnectWallet?.()}>
                              {t('Disconnect') || 'Disconnect'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
                    <h3>{t('Quick Connect') || 'Quick Connect'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Popular Wallets') || 'Popular Wallets'}</label>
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

              {/* Device Testing modal */}
              {testModal && (
                <div className="shortcut-modal" role="dialog" aria-modal="true" aria-label={t('Device Testing') || 'Device Testing'} onClick={closeTestModal}>
                  <div className="shortcut-modal-content" onClick={(e) => e.stopPropagation()}>
                    <div className="modal-header">
                      <div className="modal-icon">🧪</div>
                      <div className="modal-text">
                        <h3>
                          {testModal.type === 'mic' ? (t('Test Microphone') || 'Test Microphone') : testModal.type === 'cam' ? (t('Test Camera') || 'Test Camera') : (t('Test Speakers') || 'Test Speakers')}
                        </h3>
                        <p>
                          {testModal.type === 'mic' && (t('Speak and watch the level move') || 'Speak and watch the level move')}
                          {testModal.type === 'cam' && (t('You should see your camera preview') || 'You should see your camera preview')}
                          {testModal.type === 'spk' && (t('You should hear a short beep') || 'You should hear a short beep')}
                        </p>
                      </div>
                      <button className="modal-close" onClick={closeTestModal} aria-label={t('Close') || 'Close'}>×</button>
                    </div>
                    <div className="modal-body">
                      {testModal.type === 'mic' && (
                        <div className="device-test-mic">
                          <div className="mic-meter">
                            <div ref={micFillRef} className="mic-meter-fill" data-progress={Math.round(micLevel * 100)} />
                          </div>
                          <div className="mic-meter-label">{Math.round(micLevel * 100)}%</div>
                        </div>
                      )}
                      {testModal.type === 'cam' && (
                        <div className="device-test-cam">
                          <video ref={videoRef} className="cam-preview" autoPlay playsInline muted />
                        </div>
                      )}
                      {testModal.type === 'spk' && (
                        <div className="device-test-spk">
                          {t('A short beep should have played. If you didn\'t hear it, check your output device and volume.') || "A short beep should have played. If you didn't hear it, check your output device and volume."}
                          <div className="device-test-actions mt-10">
                            <button className="setting-button" onClick={playBeepOnce}>{t('Play test sound') || 'Play test sound'}</button>
                            {s.permissions?.speakerSelection && (
                              <button
                                className="setting-button secondary"
                                onClick={async () => {
                                  try {
                                    const dev: any = await (navigator.mediaDevices as any).selectAudioOutput?.();
                                    if (dev && dev.deviceId) {
                                      const next = { ...s, media: { ...(s.media||{}), preferredSpeakerId: dev.deviceId } } as Settings;
                                      setS(next);
                                      try { await (window as any).kymera.saveSettings({ media: { ...(s.media||{}), preferredSpeakerId: dev.deviceId } }); } catch {}
                                      setTimeout(() => void playBeepOnce(), 50);
                                    }
                                  } catch {}
                                }}
                              >
                                {t('Choose Output Device') || 'Choose Output Device'}
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                      {testError && (
                        <div className="device-test-error">
                          {testError}
                          {(/Microphone permission is disabled|Camera permission is disabled/i).test(testError) && (
                            <div className="device-test-actions">
                              <button
                                className="setting-button secondary"
                                onClick={async () => {
                                  if (!testModal) return;
                                  const key = testModal.type === 'mic' ? 'microphone' : 'camera';
                                  const next = await savePermissions({ [key]: true } as any);
                                  // small delay to persist, then retry
                                  setTimeout(() => setTestModal({ type: testModal.type }), 50);
                                }}
                              >
                                {t('Enable permission & retry') || 'Enable permission & retry'}
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="modal-actions">
                      <button className="setting-button" onClick={closeTestModal}>{t('Close') || 'Close'}</button>
                    </div>
                  </div>
                </div>
              )}

              {activeSection === 'downloads' && (
                <section className="settings-section">
                  <div className="section-header">
                    <h2>{t('Downloads') || 'Downloads'}</h2>
                    <p>{t('Manage download location and settings') || 'Manage download location and settings'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('Download Location') || 'Download Location'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Default download folder') || 'Default download folder'}</label>
                        <div className="setting-row">
                          <input 
                            className="setting-input" 
                            value={s.downloadsDir || ''} 
                            placeholder={t('Downloads folder') || 'Downloads folder'} 
                            readOnly 
                          />
                          <button 
                            className="setting-button" 
                            onClick={async () => { 
                              const dir = await (window as any).kymera.pickDownloadsDir(); 
                              if (dir) setS({ ...s, downloadsDir: dir }); 
                            }}
                          >
                            {t('Change') || 'Change'}
                          </button>
                          {s.downloadsDir && (
                            <button 
                              className="setting-button secondary" 
                              onClick={() => (window as any).kymera.openPath(s.downloadsDir!)}
                            >
                              {t('Open Folder') || 'Open Folder'}
                            </button>
                          )}
                        </div>
                        <p className="setting-help">{t('Choose where downloaded files are saved') || 'Choose where downloaded files are saved'}</p>
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {activeSection === 'history' && (
                <section className="settings-section">
      <div className="section-header">
        <h2>{t('History & Data') || 'History & Data'}</h2>
        <p>{t('Manage your browsing history and stored data') || 'Manage your browsing history and stored data'}</p>
                  </div>
                  
                  <div className="settings-card">
        <h3>{t('Browsing History') || 'Browsing History'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <div className="setting-toggle">
                          <label className="toggle-switch">
                            <input aria-label="Save browsing history" type="checkbox" checked={s.historyEnabled !== false} onChange={(e) => setS({ ...s, historyEnabled: e.target.checked })} />
                            <span className="toggle-slider"></span>
                          </label>
                          <div className="toggle-content">
          <span className="toggle-title">{t('Save browsing history') || 'Save browsing history'}</span>
          <span className="toggle-description">{t('Remember pages you visit for suggestions and history') || 'Remember pages you visit for suggestions and history'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="settings-card">
        <h3>{t('Clear History') || 'Clear History'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
      <label className="setting-label">{t('Time range to clear') || 'Time range to clear'}</label>
                        <div className="clear-options">
                          <div className="clear-checkboxes">
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clear7} onChange={(e) => { setClear7(e.target.checked); if (e.target.checked) { setClear30(false); setClearAll(false); } }} />
            <span className="radio-label">{t('Last 7 days') || 'Last 7 days'}</span>
                            </label>
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clear30} onChange={(e) => { setClear30(e.target.checked); if (e.target.checked) { setClear7(false); setClearAll(false); } }} />
            <span className="radio-label">{t('Last 30 days') || 'Last 30 days'}</span>
                            </label>
                            <label className="radio-option">
                              <input type="radio" name="clearRange" checked={clearAll} onChange={(e) => { setClearAll(e.target.checked); if (e.target.checked) { setClear7(false); setClear30(false); } }} />
            <span className="radio-label">{t('All history') || 'All history'}</span>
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
                            {t('Clear Selected History') || 'Clear Selected History'}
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
                    <h2>{t('Updates') || 'Updates'}</h2>
                    <p>{t('Keep Kymera Browser up to date with the latest features') || 'Keep Kymera Browser up to date with the latest features'}</p>
                  </div>
                  
                  <div className="settings-card">
                    <h3>{t('App Version') || 'App Version'}</h3>
                    <div className="setting-group">
                      <div className="setting-item">
                        <label className="setting-label">{t('Current version') || 'Current version'}</label>
                        <div className="version-info">
                          <span className="version-number">{version || '—'}</span>
                        </div>
                      </div>
                      <div className="setting-item">
                        <label className="setting-label">{t('Update status') || 'Update status'}</label>
                        <div className="update-status">
                          <button
                            className={`setting-button primary ${checkingUpdate ? 'loading' : ''}`}
                            disabled={checkingUpdate}
                            onClick={async () => { 
                              setCheckingUpdate(true); 
                              try { await (window as any).kymera.updates?.check?.(); } finally { /* event-driven */ } 
                            }}
                          >
                            {checkingUpdate ? (t('Checking for updates...') || 'Checking for updates...') : (t('Check for updates') || 'Check for updates')}
                          </button>
                          {updateAvailable && !downloaded && (
                            <div className="update-progress">
                              <span>{t('Update available. Downloading...') || 'Update available. Downloading...'} {progress ? `${progress.toFixed(0)}%` : ''}</span>
                              <div className="progress-bar" data-progress={progress}>
                                <div className="progress-fill"></div>
                              </div>
                            </div>
                          )}
                          {downloaded && (
                            <button 
                              className="setting-button success" 
                              onClick={() => (window as any).kymera.updates?.quitAndInstall?.()}
                            >
                              {t('Restart to update') || 'Restart to update'}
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
                  {resetting ? (t('Resetting...') || 'Resetting...') : resetSuccess ? (t('✓ Reset') || '✓ Reset') : (t('Reset All Settings') || 'Reset All Settings')}
                </button>
                <button 
                  className={`setting-button primary ${saving ? 'loading' : ''} ${saveSuccess ? 'success' : ''}`}
                  disabled={saving || resetting}
                  onClick={save}
                >
                  {saving ? (t('Saving...') || 'Saving...') : saveSuccess ? (t('✓ Saved') || '✓ Saved') : (t('Save Settings') || 'Save Settings')}
                </button>
              </div>
            </div>
          </main>
        </div>
      )}
    </div>
  );
};

const VaultSettingsCard: React.FC = () => {
  const { t } = useTranslation();
  const [status, setStatus] = useState<{ exists: boolean; unlocked: boolean } | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [changing, setChanging] = useState(false);
  const [persisting, setPersisting] = useState(false);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [entries, setEntries] = useState<Array<{ id: string; origin: string; username: string; updatedAt: number }>>([]);
  const [master1, setMaster1] = useState('');
  const [master2, setMaster2] = useState('');
  const [unlockPass, setUnlockPass] = useState('');
  const [oldPass, setOldPass] = useState('');
  const [newPass1, setNewPass1] = useState('');
  const [newPass2, setNewPass2] = useState('');

  const load = useMemo(() => async () => {
    try {
      const st = await (window as any).kymera.vault.status();
      setStatus(st);
      if (st.unlocked) {
        try { const list = await (window as any).kymera.vault.list(); setEntries(list || []); } catch { setEntries([]); }
      } else setEntries([]);
    } catch { setStatus({ exists: false, unlocked: false } as any); setEntries([]); }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const removeEntry = async (id: string) => {
    try { await (window as any).kymera.vault.remove(id); await load(); } catch {}
  };

  const formatTimeAgo = (timestamp: number) => {
    const now = Date.now();
    const diff = now - timestamp;
    const days = Math.floor(diff / (1000 * 60 * 60 * 24));
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const minutes = Math.floor(diff / (1000 * 60));
    
    if (days > 0) return `${days}d ago`;
    if (hours > 0) return `${hours}h ago`;
    if (minutes > 0) return `${minutes}m ago`;
    return 'Just now';
  };

  if (loading) {
    return (
      <div className="vault-container">
        <div className="vault-loading">
          <div className="vault-loading-spinner"></div>
          <p>{t('Loading...') || 'Loading...'}</p>
        </div>
      </div>
    );
  }

  if (!status?.exists) {
    return (
      <div className="vault-container">
        <div className="vault-setup">
          <div className="vault-setup-header">
            <div className="vault-setup-icon">🔐</div>
            <h3>{t('Local password manager') || 'Local password manager'}</h3>
            <p>{t('Use a local, encrypted vault to save and autofill passwords. Your data never leaves this device.') || 'Use a local, encrypted vault to save and autofill passwords. Your data never leaves this device.'}</p>
          </div>
          
          <div className="vault-setup-form">
            <div className="vault-input-group">
              <label htmlFor="master1">Master Password</label>
              <input 
                id="master1"
                className="vault-input" 
                type="password" 
                placeholder={t('Password') || 'Password'} 
                value={master1} 
                onChange={e => setMaster1(e.target.value)} 
              />
            </div>
            <div className="vault-input-group">
              <label htmlFor="master2">Confirm Password</label>
              <input 
                id="master2"
                className="vault-input" 
                type="password" 
                placeholder={t('Confirm Password') || 'Confirm Password'} 
                value={master2} 
                onChange={e => setMaster2(e.target.value)} 
              />
            </div>
            
            <button 
              className={`vault-btn vault-btn-primary ${creating ? 'loading' : ''}`} 
              disabled={!master1 || master1 !== master2 || creating}
              onClick={async () => {
                setCreating(true);
                try {
                  await (window as any).kymera.vault.create(master1);
                  await (window as any).kymera.vault.unlock(master1);
                  await load();
                  setMaster1('');
                  setMaster2('');
                } catch (e: any) {
                  const msg = (e && (e.message || e.toString?.())) || 'Failed to create vault';
                  alert(msg);
                }
                setCreating(false);
              }}
            >
              {creating ? (
                <>
                  <span className="vault-btn-spinner"></span>
                  {t('Loading...') || 'Loading...'}
                </>
              ) : (
                <>
                  <span>🔒</span>
                  {t('Passwords') || 'Passwords'}
                </>
              )}
            </button>
            
            <div className="vault-security-notice">
              <div className="vault-security-icon">⚠️</div>
              <div>
                <strong>Important:</strong> {t('Your master password cannot be recovered if lost.') || 'Your master password cannot be recovered if lost.'}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!status?.unlocked) {
    return (
      <div className="vault-container">
        <div className="vault-unlock">
          <div className="vault-unlock-header">
            <div className="vault-unlock-icon">🔓</div>
            <h3>{t('Passwords') || 'Passwords'}</h3>
            <p>{t('Enter your master password to access your saved credentials') || 'Enter your master password to access your saved credentials'}</p>
          </div>
          
          <div className="vault-unlock-form">
            <div className="vault-input-group">
              <label htmlFor="unlockPass">Master Password</label>
              <input 
                id="unlockPass"
                className="vault-input" 
                type="password" 
                placeholder={t('Password') || 'Password'} 
                value={unlockPass} 
                onChange={e => setUnlockPass(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && unlockPass && !unlocking) {
                    e.preventDefault();
                    setUnlocking(true);
                    (async () => {
                      try { 
                        await (window as any).kymera.vault.unlock(unlockPass); 
                        setUnlockPass(''); 
                        await load(); 
                      } catch { 
                        alert(t('Incorrect password') || 'Incorrect password'); 
                      } 
                      setUnlocking(false);
                    })();
                  }
                }}
              />
            </div>
            
            <button 
              className={`vault-btn vault-btn-primary ${unlocking ? 'loading' : ''}`} 
              disabled={!unlockPass || unlocking}
              onClick={async () => { 
                setUnlocking(true); 
                try { 
                  await (window as any).kymera.vault.unlock(unlockPass); 
                  setUnlockPass(''); 
                  await load(); 
                } catch { 
                  alert(t('Incorrect password') || 'Incorrect password'); 
                } 
                setUnlocking(false); 
              }}
            >
              {unlocking ? (
                <>
                  <span className="vault-btn-spinner"></span>
                  {t('Loading...') || 'Loading...'}
                </>
              ) : (
                <>
                  <span>🔓</span>
                  {t('Passwords') || 'Passwords'}
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="vault-container">
      {/* Vault Status Header */}
      <div className="vault-status">
        <div className="vault-status-main">
          <div className="vault-status-icon">✅</div>
          <div className="vault-status-info">
            <h3>Vault Unlocked</h3>
            <p>{entries.length} password{entries.length !== 1 ? 's' : ''} stored securely</p>
          </div>
        </div>
        <div className="vault-status-actions">
          <button 
            className="vault-btn vault-btn-secondary"
            onClick={async () => { 
              try { await (window as any).kymera.vault.lock(); } catch {} 
              await load(); 
            }}
          >
            🔒 Lock Vault
          </button>
          <button 
            className={`vault-btn vault-btn-secondary ${persisting ? 'loading' : ''}`}
            onClick={async () => { 
              setPersisting(true); 
              try { 
                const pass = prompt('Confirm master password to save encrypted vault to disk'); 
                if (pass) await (window as any).kymera.vault.persist(pass); 
              } catch { 
                alert('Persist failed'); 
              } 
              setPersisting(false); 
            }}
          >
            💾 Save to Disk
          </button>
        </div>
      </div>

      {/* Security Management */}
      <div className="vault-security">
        <div className="vault-security-header">
          <h4>Security Management</h4>
          <button 
            className="vault-link-btn"
            onClick={() => setShowChangePassword(!showChangePassword)}
          >
            {showChangePassword ? 'Cancel' : 'Change Master Password'}
          </button>
        </div>
        
        {showChangePassword && (
          <div className="vault-change-password">
            <div className="vault-input-row">
              <div className="vault-input-group">
                <label htmlFor="oldPass">Current Password</label>
                <input 
                  id="oldPass"
                  className="vault-input" 
                  type="password" 
                  placeholder="Current password" 
                  value={oldPass} 
                  onChange={e => setOldPass(e.target.value)} 
                />
              </div>
              <div className="vault-input-group">
                <label htmlFor="newPass1">New Password</label>
                <input 
                  id="newPass1"
                  className="vault-input" 
                  type="password" 
                  placeholder="New password" 
                  value={newPass1} 
                  onChange={e => setNewPass1(e.target.value)} 
                />
              </div>
              <div className="vault-input-group">
                <label htmlFor="newPass2">Confirm New</label>
                <input 
                  id="newPass2"
                  className="vault-input" 
                  type="password" 
                  placeholder="Confirm new" 
                  value={newPass2} 
                  onChange={e => setNewPass2(e.target.value)} 
                />
              </div>
            </div>
            <button 
              className={`vault-btn vault-btn-warning ${changing ? 'loading' : ''}`} 
              disabled={!oldPass || !newPass1 || newPass1 !== newPass2 || changing}
              onClick={async () => { 
                setChanging(true); 
                try { 
                  await (window as any).kymera.vault.changeMaster(oldPass, newPass1); 
                  setOldPass(''); 
                  setNewPass1(''); 
                  setNewPass2(''); 
                  setShowChangePassword(false);
                  alert('Master password changed. Vault locked.'); 
                } catch { 
                  alert('Failed to change password'); 
                } 
                setChanging(false); 
                await load(); 
              }}
            >
              {changing ? 'Changing...' : 'Update Password'}
            </button>
          </div>
        )}
      </div>

      {/* Saved Passwords */}
      <div className="vault-passwords">
        <div className="vault-passwords-header">
          <h4>Saved Passwords</h4>
          {entries.length > 0 && (
            <span className="vault-count">{entries.length} credential{entries.length !== 1 ? 's' : ''}</span>
          )}
        </div>
        
        {entries.length === 0 ? (
          <div className="vault-empty-state">
            <div className="vault-empty-icon">🔐</div>
            <h5>No passwords saved yet</h5>
            <p>Your saved credentials will appear here automatically when you use the browser to log into websites.</p>
            <div className="vault-empty-features">
              <div className="vault-feature">
                <span className="vault-feature-icon">🔒</span>
                <span>AES-256 encryption</span>
              </div>
              <div className="vault-feature">
                <span className="vault-feature-icon">🏠</span>
                <span>Local storage only</span>
              </div>
              <div className="vault-feature">
                <span className="vault-feature-icon">🚀</span>
                <span>Auto-fill ready</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="vault-entries">
            {entries.map(entry => (
              <div key={entry.id} className="vault-entry">
                <div className="vault-entry-icon">
                  <div className="vault-entry-favicon">{entry.origin.charAt(0).toUpperCase()}</div>
                </div>
                <div className="vault-entry-info">
                  <div className="vault-entry-site">{entry.origin}</div>
                  <div className="vault-entry-username">{entry.username}</div>
                </div>
                <div className="vault-entry-meta">
                  <span className="vault-entry-time">{formatTimeAgo(entry.updatedAt)}</span>
                </div>
                <div className="vault-entry-actions">
                  <button 
                    className="vault-btn vault-btn-danger-small"
                    onClick={() => {
                      if (confirm(`Remove password for ${entry.username} on ${entry.origin}?`)) {
                        removeEntry(entry.id);
                      }
                    }}
                    title="Remove credential"
                  >
                    🗑️
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
