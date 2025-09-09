import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

type DownloadItem = {
  id: string;
  filename: string;
  url: string;
  savePath: string;
  totalBytes: number;
  receivedBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted' | 'paused';
  speed: number;
  percentComplete: number;
  startTime: number;
  endTime?: number;
  mimeType: string;
  canResume: boolean;
  isPaused: boolean;
  // Formatted versions
  formattedSpeed?: string;
  formattedReceived?: string;
  formattedTotal?: string;
  timeRemaining?: string;
};

export const DownloadsPage: React.FC = () => {
  const { t } = useTranslation();
  const [activeDownloads, setActiveDownloads] = useState<DownloadItem[]>([]);
  const [downloadHistory, setDownloadHistory] = useState<DownloadItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    const offStarted = (window as any).kymera.downloads?.on?.('started', (download: DownloadItem) => {
      setActiveDownloads(prev => [download, ...prev]);
    });

    const offProgress = (window as any).kymera.downloads?.on?.('progress', (download: DownloadItem) => {
      setActiveDownloads(prev => prev.map(d => d.id === download.id ? download : d));
    });

    const offCompleted = (window as any).kymera.downloads?.on?.('completed', (download: DownloadItem) => {
      setActiveDownloads(prev => prev.filter(d => d.id !== download.id));
      setDownloadHistory(prev => [download, ...prev.filter(d => d.id !== download.id)]);
    });

    return () => {
      offStarted?.();
      offProgress?.();
      offCompleted?.();
    };
  }, []);

  async function loadData() {
    try {
      const active = await (window as any).kymera.downloads?.getActive?.() || [];
      const history = await (window as any).kymera.downloads?.getHistory?.() || [];
      setActiveDownloads(active);
      setDownloadHistory(history);
    } catch {
      setActiveDownloads([]);
      setDownloadHistory([]);
    } finally {
      setLoading(false);
    }
  }

  async function pauseDownload(id: string) {
    await (window as any).kymera.downloads?.pause?.(id);
    loadData();
  }

  async function resumeDownload(id: string) {
    await (window as any).kymera.downloads?.resume?.(id);
    loadData();
  }

  async function cancelDownload(id: string) {
    await (window as any).kymera.downloads?.cancel?.(id);
    loadData();
  }

  async function openFile(id: string) {
    await (window as any).kymera.downloads?.openFile?.(id);
  }

  async function showInFolder(id: string) {
    await (window as any).kymera.downloads?.showInFolder?.(id);
  }

  async function removeDownload(id: string) {
    await (window as any).kymera.downloads?.remove?.(id);
    loadData();
  }

  async function clearCompleted() {
    await (window as any).kymera.downloads?.clearCompleted?.();
    loadData();
  }

  async function openDownloadsFolder() {
    await (window as any).kymera.downloads?.openDownloadsFolder?.();
  }

  function formatDate(timestamp: number): string {
    return new Date(timestamp).toLocaleString();
  }

  function getStateText(item: DownloadItem): string {
    switch (item.state) {
      case 'progressing':
  return item.isPaused ? (t('Paused') || 'Paused') : (t('Downloading...') || 'Downloading...');
      case 'completed':
  return t('Completed') || 'Completed';
      case 'cancelled':
  return t('Cancelled') || 'Cancelled';
      case 'interrupted':
  return t('Failed') || 'Failed';
      default:
        return item.state;
    }
  }

  function getStateClass(state: string): string {
    switch (state) {
      case 'completed':
        return 'success';
      case 'cancelled':
      case 'interrupted':
        return 'error';
      case 'progressing':
        return 'progress';
      default:
        return '';
    }
  }

  const DownloadItemRow: React.FC<{ item: DownloadItem; isActive?: boolean }> = ({ item, isActive = false }) => (
    <div className={`download-item ${getStateClass(item.state)}`}>
      <div className="download-info">
        <div className="download-filename" title={item.filename}>
          {item.filename}
        </div>
        <div className="download-url" title={item.url}>
          {item.url}
        </div>
        <div className="download-meta">
          <span className="download-status">{getStateText(item)}</span>
          {item.state === 'progressing' && (
            <>
              <span className="download-progress">
                {item.formattedReceived} / {item.formattedTotal} ({item.percentComplete}%)
              </span>
              {item.formattedSpeed && (
                <span className="download-speed">{item.formattedSpeed}</span>
              )}
              {item.timeRemaining && (
                <span className="download-time">{item.timeRemaining} left</span>
              )}
            </>
          )}
          {item.state === 'completed' && (
            <span className="download-size">{item.formattedTotal}</span>
          )}
          <span className="download-date">{formatDate(item.startTime)}</span>
        </div>
        {item.state === 'progressing' && (
          <div className="download-progress-bar">
            <div 
              className="download-progress-fill" 
              data-progress={item.percentComplete}
            />
          </div>
        )}
      </div>
      <div className="download-actions">
        {item.state === 'progressing' && (
          <>
            {item.isPaused ? (
              <button onClick={() => resumeDownload(item.id)} title="Resume">
                ▶️
              </button>
            ) : (
              <button onClick={() => pauseDownload(item.id)} title="Pause">
                ⏸️
              </button>
            )}
            <button onClick={() => cancelDownload(item.id)} title="Cancel">
              ❌
            </button>
          </>
        )}
        {item.state === 'completed' && (
          <>
            <button onClick={() => openFile(item.id)} title="Open file">
              📄
            </button>
            <button onClick={() => showInFolder(item.id)} title="Show in folder">
              📁
            </button>
          </>
        )}
        {!isActive && (
          <button onClick={() => removeDownload(item.id)} title="Remove from list">
            🗑️
          </button>
        )}
      </div>
    </div>
  );

  if (loading) {
    return (
      <div className="downloads-page">
  <h2>{t('Downloads') || 'Downloads'}</h2>
  <div>{t('Loading...') || 'Loading...'}</div>
      </div>
    );
  }

  return (
    <div className="downloads-page">
      <div className="downloads-header">
        <h2>{t('Downloads') || 'Downloads'}</h2>
        <div className="downloads-toolbar">
          <button onClick={openDownloadsFolder} title={t('Open downloads folder') || 'Open downloads folder'}>
            📁 {t('Open folder') || 'Open folder'}
          </button>
          {downloadHistory.some(d => d.state === 'completed') && (
            <button onClick={clearCompleted} title={t('Clear completed downloads') || 'Clear completed downloads'}>
              🧹 {t('Clear completed') || 'Clear completed'}
            </button>
          )}
        </div>
      </div>

      {activeDownloads.length > 0 && (
        <section className="downloads-section">
          <h3>{t('Current Downloads') || 'Current Downloads'} ({activeDownloads.length})</h3>
          <div className="downloads-list">
            {activeDownloads.map(item => (
              <DownloadItemRow key={item.id} item={item} isActive={true} />
            ))}
          </div>
        </section>
      )}

      <section className="downloads-section">
        <h3>{t('Download History') || 'Download History'}</h3>
        {downloadHistory.length === 0 ? (
          <div className="downloads-empty">
            <p>{t("No downloads yet.") || 'No downloads yet.'}</p>
            <p>{t("When you download files, they'll appear here.") || "When you download files, they'll appear here."}</p>
          </div>
        ) : (
          <div className="downloads-list">
            {downloadHistory.map(item => (
              <DownloadItemRow key={item.id} item={item} />
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
