import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './ui/App';
import './styles.css';
import { I18nextProvider } from 'react-i18next';
import { setupI18n } from './i18n';

const container = document.getElementById('root');
if (container) {
  const root = createRoot(container);
  const Bootstrap: React.FC = () => {
    const [ready, setReady] = useState(false);
    const [i18n, setI18n] = useState<any>(null);
    useEffect(() => {
      (async () => {
        try {
          const settings = await (window as any).kymera.getSettings?.();
          const sel = settings?.language || 'system';
          const loc = sel === 'system' ? (navigator.language || 'en-US') : sel;
          const lang = loc.split('-')[0];
          const instance = await setupI18n(lang);
          setI18n(instance);
        } catch {
          const instance = await setupI18n('en');
          setI18n(instance);
        } finally {
          setReady(true);
        }
      })();
    }, []);
    if (!ready || !i18n) return null;
    return (
      <I18nextProvider i18n={i18n}>
        <App />
      </I18nextProvider>
    );
  };
  root.render(<Bootstrap />);
}
