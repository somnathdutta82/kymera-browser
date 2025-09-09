// Basic EIP-1193-like shim placeholder; to be replaced/extended with real wallet integration
(function () {
  const emitter = new EventTarget();
  const callbacks = new Map<number, (result: any, error?: any) => void>();
  let rpcId = 1;
  const wrappers = new Map<string, Map<Function, EventListener>>();

  const state = {
    accounts: [] as string[],
    chainId: null as null | number | string,
  };

  function emit(event: string, params: any) {
    const e = new CustomEvent(event, { detail: params });
    emitter.dispatchEvent(e);
  }

  window.addEventListener('message', (ev) => {
    const data = ev.data || {};
    if (!data || !data.__kymera) return;
    if (data.type === 'wc:response') {
      const cb = callbacks.get(data.id);
      if (cb) {
        callbacks.delete(data.id);
        cb(data.result, data.error);
      }
    } else if (data.type === 'wc:event') {
      const { event, params } = data;
      if (event === 'accountsChanged') {
        state.accounts = Array.isArray(params) ? params : [];
        // Maintain selectedAddress convenience
        (provider as any).selectedAddress = state.accounts[0] || null;
      } else if (event === 'chainChanged') {
        state.chainId = params;
        (provider as any).chainId = params;
      }
      emit(event, params);
    }
  });

  const provider: any = {
    isKymera: true,
    // EIP-1193 convenience fields (will be kept in sync on events)
    selectedAddress: null,
    chainId: null,
    request: async ({ method, params }: { method: string; params?: any[] }) => {
      const id = rpcId++;
      const payload = { id, jsonrpc: '2.0', method, params };
      const p = new Promise((resolve, reject) => {
        callbacks.set(id, (result, error) => {
          if (error) reject(new Error(error.message || String(error)));
          else resolve(result);
        });
      });
      window.postMessage({ __kymera: true, type: 'wc:request', payload }, '*');
      return p;
    },
    on: (event: string, handler: (params: any) => void) => {
      let map = wrappers.get(event);
      if (!map) { map = new Map(); wrappers.set(event, map); }
      const wrapper = ((e: any) => handler(e.detail)) as EventListener;
      map.set(handler as any, wrapper);
      emitter.addEventListener(event, wrapper);
    },
    removeListener: (event: string, handler: (params: any) => void) => {
      const map = wrappers.get(event);
      const wrapper = map?.get(handler as any);
      if (wrapper) {
        emitter.removeEventListener(event, wrapper);
        map!.delete(handler as any);
      }
    },
  };

  // Expose as window.ethereum to support many dApps expecting EIP-1193
  Object.defineProperty(window, 'ethereum', {
    value: provider,
    writable: false,
    configurable: false,
  });
})();

// Monitor geolocation and media usage for status bar
(function(){
  try {
    // Geolocation wrappers
    const geo: any = navigator.geolocation;
    if (geo) {
      let activeWatches = 0;
      const origGet = geo.getCurrentPosition?.bind(geo);
      const origWatch = geo.watchPosition?.bind(geo);
      const origClear = geo.clearWatch?.bind(geo);
      if (origGet) {
        geo.getCurrentPosition = function(success: PositionCallback, error?: PositionErrorCallback, options?: PositionOptions) {
          try { window.postMessage({ __kymera: true, type: 'geo:active' }, '*'); } catch {}
          const wrappedSuccess: PositionCallback = (pos: any) => {
            try { setTimeout(() => { window.postMessage({ __kymera: true, type: 'geo:inactive' }, '*'); }, 0); } catch {}
            try { success(pos); } catch {}
          };
          const wrappedError: PositionErrorCallback | undefined = error ? ((err: any) => {
            try { setTimeout(() => { window.postMessage({ __kymera: true, type: 'geo:inactive' }, '*'); }, 0); } catch {}
            try { (error as any)(err); } catch {}
          }) : undefined;
          return origGet(wrappedSuccess, wrappedError, options);
        } as any;
      }
      if (origWatch) {
        geo.watchPosition = function(success: PositionCallback, error?: PositionErrorCallback, options?: PositionOptions) {
          try { activeWatches++; window.postMessage({ __kymera: true, type: 'geo:active' }, '*'); } catch {}
          return origWatch((pos: any) => success(pos), (err: any) => error?.(err), options);
        };
      }
      if (origClear) {
        geo.clearWatch = function(id: number) {
          try { origClear(id); } finally {
            activeWatches = Math.max(0, activeWatches - 1);
            if (activeWatches === 0) try { window.postMessage({ __kymera: true, type: 'geo:inactive' }, '*'); } catch {}
          }
        };
      }
    }
  } catch {}

  try {
    // Media (camera/microphone) wrappers
    const md: any = navigator.mediaDevices;
    if (md && typeof md.getUserMedia === 'function') {
      const origGUM = md.getUserMedia.bind(md);
      md.getUserMedia = async function(constraints: MediaStreamConstraints): Promise<MediaStream> {
        // Apply preferred devices if specified via message
        try {
          const prefs = (window as any).__kymeraMediaPrefs || {};
          if (prefs.preferredMicId) {
            constraints = constraints || {};
            (constraints as any).audio = constraints.audio === true ? { deviceId: { exact: prefs.preferredMicId } } : (typeof constraints.audio === 'object' ? { ...constraints.audio, deviceId: { exact: prefs.preferredMicId } } : constraints.audio);
          }
          if (prefs.preferredCamId) {
            constraints = constraints || {};
            (constraints as any).video = constraints.video === true ? { deviceId: { exact: prefs.preferredCamId } } : (typeof constraints.video === 'object' ? { ...constraints.video, deviceId: { exact: prefs.preferredCamId } } : constraints.video);
          }
        } catch {}
        const stream: MediaStream = await origGUM(constraints);
        const hasAudio = stream.getAudioTracks().some(t => t.enabled && !t.muted);
        const hasVideo = stream.getVideoTracks().some(t => t.enabled);
        try { window.postMessage({ __kymera: true, type: 'media:active', audio: hasAudio, video: hasVideo }, '*'); } catch {}
        const handleMaybeInactive = () => {
          const anyLive = stream.getTracks().some(t => t.readyState === 'live');
          if (!anyLive) {
            try { window.postMessage({ __kymera: true, type: 'media:inactive' }, '*'); } catch {}
          }
        };
        stream.getTracks().forEach(t => {
          t.addEventListener('ended', handleMaybeInactive);
          t.addEventListener('mute', handleMaybeInactive as any);
          t.addEventListener('inactive', handleMaybeInactive as any);
          t.addEventListener('stop', handleMaybeInactive as any);
        });
        return stream;
      };
    }
  } catch {}
  // Audio (speaker) usage detection
  try {
    const playing = new Set<HTMLMediaElement>();
    const update = () => {
      try {
        if (playing.size > 0) window.postMessage({ __kymera: true, type: 'audio:play' }, '*');
        else window.postMessage({ __kymera: true, type: 'audio:stop' }, '*');
      } catch {}
    };
    const consider = (el: any) => {
      try {
        if (!el || el.readyState === 0) return;
        if (el.paused || el.muted || el.volume === 0) { playing.delete(el); return; }
        playing.add(el);
      } catch {}
    };
    document.addEventListener('play', (e: any) => { consider(e.target); update(); }, true);
    document.addEventListener('timeupdate', (e: any) => { consider(e.target); update(); }, true);
    ['pause', 'ended', 'abort', 'emptied', 'suspend'].forEach(ev => {
      document.addEventListener(ev, (e: any) => { try { playing.delete(e.target as any); update(); } catch {} }, true);
    });
    document.addEventListener('volumechange', (e: any) => { const el: any = e.target; if (el.muted || el.volume === 0) playing.delete(el); else consider(el); update(); }, true);
  } catch {}

  // Bluetooth active connection detection
  try {
    const nb: any = (navigator as any).bluetooth;
    if (nb && typeof nb.requestDevice === 'function') {
      let activeConnections = 0;
      const origReq = nb.requestDevice.bind(nb);
      nb.requestDevice = async function(options: any) {
        const device: any = await origReq(options);
        try {
          const wrapDevice = (d: any) => {
            try {
              if (d && d.gatt && typeof d.gatt.connect === 'function') {
                const origConnect = d.gatt.connect.bind(d.gatt);
                if (!(d.gatt as any).__kymeraWrapped) {
                  (d.gatt as any).__kymeraWrapped = true;
                  d.gatt.connect = async function() {
                    const res = await origConnect();
                    try { if (++activeConnections === 1) window.postMessage({ __kymera: true, type: 'bluetooth:active' }, '*'); } catch {}
                    return res;
                  };
                }
              }
              d.addEventListener('gattserverdisconnected', () => {
                try { activeConnections = Math.max(0, activeConnections - 1); if (activeConnections === 0) window.postMessage({ __kymera: true, type: 'bluetooth:inactive' }, '*'); } catch {}
              });
            } catch {}
          };
          wrapDevice(device);
        } catch {}
        return device;
      };
    }
  } catch {}
  // Honor autoplay and mute default for page media tags
  try {
    const applyMute = () => {
      try {
        const prefs = (window as any).__kymeraMediaPrefs || {};
        if (prefs.muteByDefault) {
          document.querySelectorAll('audio,video').forEach((el: any) => {
            try { el.muted = true; } catch {}
          });
        }
      } catch {}
    };
    applyMute();
    new MutationObserver(applyMute).observe(document.documentElement, { childList: true, subtree: true });
  } catch {}

  // Receive media prefs from host
  window.addEventListener('message', (ev) => {
    const data = ev.data || {};
    if (!data || !data.__kymera) return;
    if (data.type === 'media:prefs') {
      (window as any).__kymeraMediaPrefs = data.prefs || {};
      // Re-apply mute if needed
      try {
        if ((window as any).__kymeraMediaPrefs?.muteByDefault) {
          document.querySelectorAll('audio,video').forEach((el: any) => { try { el.muted = true; } catch {} });
        }
      } catch {}
    }
  });
})();

// Site Notifications wrapper: emulate Notification API gated by host permissions
(function(){
  try {
    // We'll ask the host (renderer) for permission status via postMessage handshake.
    // The renderer will respond with current settings-based permission.
    let permission: NotificationPermission = 'default';
    function requestPermission(): Promise<NotificationPermission> {
      return new Promise((resolve) => {
        try {
          const id = 'perm-' + Math.random().toString(36).slice(2);
          const handler = (ev: MessageEvent) => {
            const data = (ev.data || {}) as any;
            if (!data || !data.__kymera) return;
            if (data.type === 'notifications:permission' && data.id === id) {
              try { window.removeEventListener('message', handler); } catch {}
              permission = data.permission === 'granted' ? 'granted' : (data.permission === 'denied' ? 'denied' : 'default');
              resolve(permission);
            }
          };
          window.addEventListener('message', handler);
          window.postMessage({ __kymera: true, type: 'notifications:queryPermission', id }, '*');
        } catch { resolve(permission); }
      });
    }

    class KymeraNotification {
      public static permission: NotificationPermission = 'default';
      public static requestPermission(cb?: (perm: NotificationPermission) => void) {
        const p = requestPermission();
        if (cb) p.then(cb);
        return p;
      }
      title: string; options: any;
      constructor(title: string, options?: any) {
        this.title = String(title || '');
        this.options = options || {};
        if (!this.title) return;
        if (permission !== 'granted') {
          // Try to request once automatically
          requestPermission().then((perm) => {
            if (perm === 'granted') {
              try { window.postMessage({ __kymera: true, type: 'notifications:show', title: this.title, options: this.options }, '*'); } catch {}
            }
          });
        } else {
          try { window.postMessage({ __kymera: true, type: 'notifications:show', title: this.title, options: this.options }, '*'); } catch {}
        }
      }
      close() {/* no-op for now */}
    }
    Object.defineProperty(KymeraNotification, 'permission', { get: () => permission });
    if (!(window as any).Notification) {
      (window as any).Notification = KymeraNotification as any;
    } else {
      // Patch existing to still route via host if granted
      try {
        (window as any).Notification = KymeraNotification as any;
      } catch {}
    }
  } catch {}
})();

// Basic credential capture & autofill helper
(function(){
  function getOrigin() {
    try { const u = new URL(location.href); return `${u.protocol}//${u.host}`; } catch { return location.origin; }
  }

  function findLoginForms() {
    const forms = Array.from(document.querySelectorAll('form')) as HTMLFormElement[];
    return forms.filter(f => f.querySelector('input[type="password"]'));
  }

  async function requestAutofill() {
    try {
      window.postMessage({ __kymera: true, type: 'vault:requestAutofill', origin: getOrigin() }, '*');
    } catch {}
  }

  function wireCapture() {
    findLoginForms().forEach(form => {
      if ((form as any).__kymeraWired) return; (form as any).__kymeraWired = true;
      form.addEventListener('submit', () => {
        try {
          const inputs = Array.from(form.querySelectorAll('input')) as HTMLInputElement[];
          const pwd = inputs.find(i => i.type === 'password')?.value || '';
          const user = inputs.find(i => /email|user|login|name/i.test(i.name || i.autocomplete || ''))?.value || '';
          if (pwd && user) {
            window.postMessage({ __kymera: true, type: 'vault:capture', origin: getOrigin(), username: user, password: pwd }, '*');
          }
        } catch {}
      }, { capture: true });
    });
  }

  try { wireCapture(); } catch {}
  try { requestAutofill(); } catch {}
  new MutationObserver(() => { try { wireCapture(); } catch {} }).observe(document.documentElement, { childList: true, subtree: true });

  // Receive autofill directive from host and populate fields
  window.addEventListener('message', (ev) => {
    const data = (ev.data || {}) as any;
    if (!data || !data.__kymera) return;
    if (data.type === 'vault:autofill') {
      try {
        const entry = data.entry as { username: string; password: string } | undefined;
        if (!entry) return;
        // Heuristics to locate relevant inputs on the current document
        const forms = findLoginForms();
        const form = forms[0] || (document.querySelector('form') as HTMLFormElement | null);
        const inputs = form ? Array.from(form.querySelectorAll('input')) as HTMLInputElement[] : Array.from(document.querySelectorAll('input')) as HTMLInputElement[];
        const userField = inputs.find(i => /email|user|login|name/i.test(i.name || i.id || i.autocomplete || '')) || inputs.find(i => i.type === 'text');
        const passField = inputs.find(i => i.type === 'password');
        if (userField) { try { userField.focus(); userField.value = entry.username; userField.dispatchEvent(new Event('input', { bubbles: true })); } catch {} }
        if (passField) { try { passField.focus(); passField.value = entry.password; passField.dispatchEvent(new Event('input', { bubbles: true })); } catch {} }
      } catch { /* ignore */ }
    }
  });
})();

// Picture-in-Picture (PiP) bridge: enable host to toggle/query PiP inside the page
(function(){
  function getPipState() {
    try {
      return {
        enabled: !!(document as any).pictureInPictureEnabled,
        active: !!(document as any).pictureInPictureElement,
      };
    } catch { return { enabled: false, active: false }; }
  }

  function postState() {
    try { window.postMessage({ __kymera: true, type: 'pip:state', ...getPipState() }, '*'); } catch {}
  }

  function pickVideo(): HTMLVideoElement | null {
    try {
      const vids = Array.from(document.querySelectorAll('video')) as HTMLVideoElement[];
      if (!vids.length) return null;
      // Prefer videos that are ready and not explicitly disabled
      const candidates = vids.filter(v => !(v as any).disablePictureInPicture && v.readyState >= 2);
      const v = candidates[0] || vids[0];
      try { v.removeAttribute('disablepictureinpicture'); } catch {}
      return v || null;
    } catch { return null; }
  }

  // Bubble listeners to detect PiP changes
  try {
    document.addEventListener('enterpictureinpicture', () => {
      try { window.postMessage({ __kymera: true, type: 'pip:changed', active: true }, '*'); } catch {}
    }, true);
    document.addEventListener('leavepictureinpicture', () => {
      try { window.postMessage({ __kymera: true, type: 'pip:changed', active: false }, '*'); } catch {}
    }, true);
  } catch {}

  // Handle host messages for PiP control
  window.addEventListener('message', async (ev) => {
    const data = (ev.data || {}) as any;
    if (!data || !data.__kymera) return;
    const t = String(data.type || '');
    if (!t.startsWith('pip:')) return;
    try {
      if (t === 'pip:toggle') {
        if ((document as any).pictureInPictureElement) {
          try { await (document as any).exitPictureInPicture(); } catch {}
        } else {
          const v = pickVideo();
          if (v && (v as any).requestPictureInPicture) {
            try { await (v as any).requestPictureInPicture(); } catch (e: any) {
              try { window.postMessage({ __kymera: true, type: 'pip:error', message: String(e?.message || e) }, '*'); } catch {}
            }
          }
        }
        postState();
      } else if (t === 'pip:enter') {
        const v = pickVideo();
        if (v && (v as any).requestPictureInPicture) {
          try { await (v as any).requestPictureInPicture(); } catch (e: any) {
            try { window.postMessage({ __kymera: true, type: 'pip:error', message: String(e?.message || e) }, '*'); } catch {}
          }
        }
        postState();
      } else if (t === 'pip:exit') {
        try { await (document as any).exitPictureInPicture(); } catch {}
        postState();
      } else if (t === 'pip:query') {
        postState();
      }
    } catch {}
  });

  // Send initial state after load
  try { setTimeout(postState, 0); } catch {}
})();
