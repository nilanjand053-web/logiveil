import { useEffect, useState, useCallback } from 'react';
import { Bell, CheckCheck, Heart, MessageCircle, UserPlus, Users, AtSign, Repeat2 } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { api, formatRelativeTime } from '../lib/constants.js';

function notifIcon(type) {
  switch (type) {
    case 'react': return <Heart size={15} style={{ color: 'var(--accent)' }} />;
    case 'comment':
    case 'reply': return <MessageCircle size={15} style={{ color: 'var(--blue)' }} />;
    case 'follow': return <UserPlus size={15} style={{ color: 'var(--purple)' }} />;
    case 'group_join': return <Users size={15} style={{ color: 'var(--purple)' }} />;
    case 'mention': return <AtSign size={15} style={{ color: 'var(--accent)' }} />;
    case 'quote': return <Repeat2 size={15} style={{ color: 'var(--blue)' }} />;
    default: return <Bell size={15} />;
  }
}

export function NotificationsView({ onOpenPost, onOpenProfile, onOpenChat, onBadgesRefresh }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/api/notifications');
      setItems(data.notifications || []);
    } catch {} finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markAllRead = async () => {
    await api('/api/notifications/read-all', { method: 'POST' });
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    onBadgesRefresh?.();
  };

  const handleOpen = async (n) => {
    if (!n.isRead) {
      await api(`/api/notifications/${n.id}/read`, { method: 'POST' }).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, isRead: true } : x)));
      onBadgesRefresh?.();
    }
    if (n.entityType === 'post' && n.entityId) {
      api(`/api/posts/${n.entityId}`).then((d) => onOpenPost?.(d.post)).catch(() => {});
    } else if (n.entityType === 'user' && n.entityId) {
      onOpenProfile?.(n.entityId);
    } else if (n.entityType === 'conversation' && n.entityId) {
      onOpenChat?.(n.entityId);
    }
  };

  const unread = items.filter((i) => !i.isRead).length;

  return (
    <div>
      <div className="page-hero">
        <div>
          <h1 className="page-title">Notifications</h1>
          <p className="page-subtitle">Reactions, replies, mentions, new followers, and group invites.</p>
        </div>
        {unread > 0 && (
          <button type="button" className="btn-secondary" onClick={markAllRead}>
            <CheckCheck size={16} /> Mark all read ({unread})
          </button>
        )}
      </div>

      {loading ? (
        <div className="empty-state"><p className="empty-text" style={{ margin: 0 }}>Checking activity…</p></div>
      ) : items.length === 0 ? (
        <div className="empty-state">
          <div className="empty-emoji">🔔</div>
          <h3 className="empty-title">All quiet for now</h3>
          <p className="empty-text">When people react to your posts, reply, mention you, or follow you, it will appear right here.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((n) => (
            <button
              key={n.id}
              type="button"
              className={`notif-row ${n.isRead ? '' : 'unread'}`}
              onClick={() => handleOpen(n)}
            >
              <div style={{ position: 'relative' }}>
                <Avatar user={n.actor || { displayName: 'L', avatarColor: '#7C3AED' }} size={40} />
                <span className="notif-type-badge">{notifIcon(n.type)}</span>
              </div>
              <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
                <div style={{ fontSize: '0.9rem', fontWeight: n.isRead ? 500 : 700, color: 'var(--ink)' }}>
                  {n.message}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ink-faint)' }}>{formatRelativeTime(n.createdAt)}</div>
              </div>
              {!n.isRead && <span className="unread-dot" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
