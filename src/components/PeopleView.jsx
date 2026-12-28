import { useEffect, useState } from 'react';
import { UserPlus, UserCheck, MessageCircle, Search } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { api } from '../lib/constants.js';

export function PeopleView({ currentUser, onAuthRequired, onOpenProfile, onMessageUser, showToast }) {
  const [users, setUsers] = useState([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await api(`/api/users?q=${encodeURIComponent(q.trim())}`);
        setUsers(data.users || []);
      } catch {
        setUsers([]);
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => clearTimeout(t);
  }, [q]);

  const handleFollow = async (targetId) => {
    if (!currentUser) return onAuthRequired();
    try {
      const data = await api(`/api/users/${targetId}/follow`, { method: 'POST' });
      setUsers((prev) => prev.map((u) => (u.id === targetId ? data.user : u)));
      showToast(data.user.isFollowing ? `Following @${data.user.username}` : `Unfollowed @${data.user.username}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  return (
    <div>
      <div className="page-hero">
        <div>
          <h1 className="page-title">Discover People</h1>
          <p className="page-subtitle">Find writers, thinkers, comedians, and storytellers on Logiveil.</p>
        </div>
      </div>

      <div className="search-box" style={{ marginBottom: 16 }}>
        <Search size={16} />
        <input className="search-input" placeholder="Search by name, @username, or bio…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {loading ? (
        <div className="empty-state"><p className="empty-text" style={{ margin: 0 }}>Finding people…</p></div>
      ) : users.length === 0 ? (
        <div className="empty-state">
          <div className="empty-emoji">👋</div>
          <h3 className="empty-title">No members match yet</h3>
          <p className="empty-text">Be one of the founding voices — create your account and share Logiveil with friends.</p>
        </div>
      ) : (
        <div className="comm-grid">
          {users.map((u) => {
            const isMe = currentUser?.id === u.id;
            return (
              <div key={u.id} className="comm-card" style={{ padding: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 10 }}>
                  <button type="button" onClick={() => onOpenProfile(u.username)}>
                    <Avatar user={u} size={48} />
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <button type="button" className="comm-card-name" style={{ textAlign: 'left', fontSize: '1.05rem' }} onClick={() => onOpenProfile(u.username)}>
                      {u.displayName}
                    </button>
                    <div className="comm-card-slug">@{u.username}</div>
                  </div>
                </div>
                <p className="comm-card-tagline" style={{ marginBottom: 12 }}>
                  {u.bio || 'Member of Logiveil.'}
                </p>
                <div className="comm-card-footer">
                  <span>{u.followerCount} {u.followerCount === 1 ? 'follower' : 'followers'} · {u.postCount} {u.postCount === 1 ? 'post' : 'posts'}</span>
                  {!isMe && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="icon-btn" style={{ width: 30, height: 30 }} title="Message" onClick={() => (currentUser ? onMessageUser(u.id) : onAuthRequired())}>
                        <MessageCircle size={15} />
                      </button>
                      <button
                        type="button"
                        className={u.isFollowing ? 'btn-secondary' : 'btn-primary'}
                        style={{ padding: '4px 11px', fontSize: '0.75rem' }}
                        onClick={() => handleFollow(u.id)}
                      >
                        {u.isFollowing ? <><UserCheck size={12} /> Following</> : <><UserPlus size={12} /> Follow</>}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
