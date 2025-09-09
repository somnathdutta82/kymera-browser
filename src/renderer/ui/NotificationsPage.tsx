import React from 'react';

export const NotificationsPage: React.FC<{ items: Array<{ id: string; title: string; message?: string }>; onTest?: () => void; }> = ({ items, onTest }) => {
  return (
    <div className="notifications-page">
      <h2>Notifications</h2>
      <p>This page lists recent in-app notifications (including site notifications). Sites that call the Notification API will appear here if notifications are enabled in Settings.</p>
  <div className="notification-test">
        <button className="setting-button" onClick={onTest}>Send Test Notification</button>
      </div>
      <div className="notification-list">
        {items.map(n => (
          <div key={n.id} className="notification-item">
            <div className="notification-title">{n.title}</div>
            {n.message && <div className="notification-body">{n.message}</div>}
          </div>
        ))}
        {items.length === 0 && <div className="notification-empty">No notifications yet.</div>}
      </div>
    </div>
  );
};

export default NotificationsPage;