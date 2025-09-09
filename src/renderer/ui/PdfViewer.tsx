import React, { useEffect, useRef } from 'react';

type PdfViewerProps = {
  src: string;
  preload: string;
  tabId: string;
  isPrivate?: boolean;
};

// Simple PDF viewer that leverages Chromium's built-in PDF viewer inside a webview.
// Using a webview keeps our HTTPS-only and permission policies consistent with the rest of the browser.
export default function PdfViewer({ src, preload, tabId, isPrivate }: PdfViewerProps) {
  const wvRef = useRef<Electron.WebviewTag | null>(null);

  useEffect(() => {
    const wv = wvRef.current;
    if (!wv) return;
    try {
      // Set up minimal listeners (optional, mainly for future enhancements)
      const onDomReady = () => {
        // Zoom fit-width could be applied via CSS zoom if needed.
      };
      wv.addEventListener('dom-ready', onDomReady);
      return () => {
        try { wv.removeEventListener('dom-ready', onDomReady); } catch {}
      };
    } catch {}
  }, [src]);

  return (
    <div className="pdf-viewer">
      <div className="pdf-toolbar">
        <div className="pdf-toolbar-left">
          <span className="pdf-title" title={src}>PDF</span>
        </div>
        <div className="pdf-toolbar-actions">
          <button className="setting-button secondary" onClick={() => { try { window.open(src, '_blank'); } catch {} }}>Open externally</button>
          <a className="setting-button" href={src} target="_blank" rel="noreferrer" download>
            Download
          </a>
        </div>
      </div>
      <div className="pdf-canvas">
        <webview
          className="pdf-webview"
          ref={(el) => { wvRef.current = (el as unknown as Electron.WebviewTag | null); }}
          src={src}
          preload={preload}
          partition={isPrivate ? `kymera-private-${tabId}` : undefined}
        />
      </div>
    </div>
  );
}
