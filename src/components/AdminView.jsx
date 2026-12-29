import { useEffect, useState, useCallback } from 'react';
import { Crown, Shield, Trash2, Ban, Check, X, Megaphone, Search, Users, Flag } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { api, formatRelativeTime } from '../lib/constants.js';

export function AdminView({ currentUser, onAnnouncementUpdated, onDailyPromptUpdated, onOpenProfile, showToast }) {
  const [tab, setTab] = useState('overview'); // 'overview' | 'reports' | 'users'
  const [stats, setStats] = useState(null);
  const [announcement, setAnnouncement] = useState('');
  const [dailyPrompt, setDailyPrompt] = useState('');
  const [reports, setReports] = useState([]);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState('');
  const [savingBanner, setSavingBanner] = useState(false);
  const [savingPrompt, setSavingPrompt] = useState(false);

  const isOwner = currentUser?.role === 'owner';

  const loadOverview = useCallback(async () => {
    try {
      const data = await api('/api/admin/overview');
      setStats(data.stats);
      setAnnouncement(data.announcement || '');
      setDailyPrompt(data.dailyPrompt || '');
    } catch (err) {
      showToast(err.message);
    }
  }, [showToast]);

  const loadReports = useCallback(async () => {
    try {
      const data = await api('/api/admin/reports');
      setReports(data.reports || []);
    } catch {}
  }, []);

  const loadUsers = useCallback(async () => {
    try {
      const data = await api(`/api/admin/users?q=${encodeURIComponent(userSearch.trim())}`);
      setUsers(data.users || []);
    } catch {}
  }, [userSearch]);

  useEffect(() => {
    loadOverview();
    loadReports();
  }, [loadOverview, loadReports]);

  useEffect(() => {
    if (tab === 'users') {
      const t = setTimeout(loadUsers, 150);
      return () => clearTimeout(t);
    }
  }, [tab, loadUsers]);

  const saveAnnouncement = async (e) => {
    e.preventDefault();
    setSavingBanner(true);
    try {
      const data = await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ announcement }),
      });
      onAnnouncementUpdated?.(data.announcement);
      showToast(data.announcement ? 'Announcement published!' : 'Announcement cleared');
    } catch (err) {
      showToast(err.message);
    } finally {
      setSavingBanner(false);
    }
  };

  const saveDailyPrompt = async (e) => {
    e.preventDefault();
    setSavingPrompt(true);
    try {
      const data = await api('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify({ dailyPrompt }),
      });
      onDailyPromptUpdated?.(data.dailyPrompt);
      showToast(data.dailyPrompt ? 'Daily debate prompt updated!' : 'Reverted to automatic daily prompt');
    } catch (err) {
      showToast(err.message);
    } finally {
      setSavingPrompt(false);
    }
  };

  const handleReportAction = async (id, status, deleteTarget = false) => {
    try {
      await api(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, deleteTarget }),
      });
      showToast(deleteTarget ? 'Content deleted & report resolved' : `Report marked ${status}`);
      loadReports();
      loadOverview();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleBanToggle = async (targetUser) => {
    try {
      const data = await api(`/api/admin/users/${targetUser.id}/ban`, { method: 'POST' });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
      showToast(data.user.isBanned ? `Suspended @${targetUser.username}` : `Restored @${targetUser.username}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleRoleToggle = async (targetUser) => {
    const nextRole = targetUser.role === 'moderator' ? 'user' : 'moderator';
    try {
      const data = await api(`/api/admin/users/${targetUser.id}/role`, {
        method: 'POST',
        body: JSON.stringify({ role: nextRole }),
      });
      setUsers((prev) => prev.map((u) => (u.id === targetUser.id ? data.user : u)));
      showToast(`@${targetUser.username} is now ${nextRole}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  return (
    <div>
      <div className="page-hero">
        <div>
          <h1 className="page-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Crown size={26} style={{ color: 'var(--accent)' }} />
            {isOwner ? 'Owner Console' : 'Moderator Console'}
          </h1>
          <p className="page-subtitle">Manage Logiveil, review reports, suspend abusive accounts, and publish announcements.</p>
        </div>
      </div>

      <div className="stream-tabs" style={{ marginBottom: 18 }}>
        <button type="button" className={`feed-tab ${tab === 'overview' ? 'active' : ''}`} onClick={() => setTab('overview')}>
          Overview
        </button>
        <button type="button" className={`feed-tab ${tab === 'reports' ? 'active' : ''}`} onClick={() => { setTab('reports'); loadReports(); }}>
          Reports {stats?.openReports > 0 ? `(${stats.openReports})` : ''}
        </button>
        <button type="button" className={`feed-tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          Users ({stats?.users || 0})
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <div className="stats-grid">
            <div className="stat-card"><span>Users</span><strong>{stats?.users ?? '—'}</strong></div>
            <div className="stat-card"><span>Posts</span><strong>{stats?.posts ?? '—'}</strong></div>
            <div className="stat-card"><span>Communities</span><strong>{stats?.communities ?? '—'}</strong></div>
            <div className="stat-card"><span>Groups</span><strong>{stats?.groups ?? '—'}</strong></div>
            <div className="stat-card"><span>Messages</span><strong>{stats?.messages ?? '—'}</strong></div>
            <div className="stat-card accent"><span>Open Reports</span><strong>{stats?.openReports ?? '—'}</strong></div>
          </div>

          {isOwner && (
            <form className="side-card" style={{ marginTop: 18 }} onSubmit={saveAnnouncement}>
              <h3 className="side-card-title">
                <Megaphone size={17} style={{ color: 'var(--accent)' }} /> Site-Wide Announcement Banner
              </h3>
              <p style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', margin: '0 0 10px' }}>
                Broadcast an update, launch message, or maintenance notice to everyone on Logiveil. Leave empty to hide.
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="e.g. Welcome to Logiveil Beta! Report any bugs in #feedback."
                  value={announcement}
                  onChange={(e) => setAnnouncement(e.target.value)}
                  maxLength={280}
                />
                <button type="submit" className="btn-primary" disabled={savingBanner}>
                  {savingBanner ? 'Saving…' : 'Update Banner'}
                </button>
              </div>
            </form>
          )}

          {isOwner && (
            <form className="side-card" style={{ marginTop: 14 }} onSubmit={saveDailyPrompt}>
              <h3 className="side-card-title">
                🔥 Custom Daily Debate Prompt
              </h3>
              <p style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', margin: '0 0 10px' }}>
                Override today&apos;s automatic debate question shown at the top of the Home Feed. Leave blank to auto-rotate daily!
              </p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 220 }}
                  placeholder="e.g. What is the single most overrated food in India?"
                  value={dailyPrompt}
                  onChange={(e) => setDailyPrompt(e.target.value)}
                  maxLength={220}
                />
                <button type="submit" className="btn-secondary" disabled={savingPrompt}>
                  {savingPrompt ? 'Saving…' : 'Set Prompt'}
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {tab === 'reports' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {reports.length === 0 ? (
            <div className="empty-state">
              <div className="empty-emoji">🛡️</div>
              <h3 className="empty-title">No reports yet</h3>
              <p className="empty-text">Flagged posts, comments, and accounts will show up here for review.</p>
            </div>
          ) : (
            reports.map((r) => (
              <div key={r.id} className="side-card" style={{ borderColor: r.status === 'open' ? 'rgba(255, 122, 26, 0.5)' : undefined }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 6 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, fontSize: '0.85rem' }}>
                    <Flag size={14} style={{ color: 'var(--accent)' }} />
                    {r.targetType.toUpperCase()} · {r.reason}
                  </span>
                  <span className={`comment-tag ${r.status === 'open' ? 'Counter' : 'Add-on'}`}>{r.status}</span>
                </div>
                <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--bg)', fontSize: '0.86rem', marginBottom: 6 }}>
                  {r.preview}
                </div>
                {r.details && <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginBottom: 6 }}>Note: {r.details}</div>}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, fontSize: '0.75rem', color: 'var(--ink-faint)' }}>
                  <span>Reported by @{r.reporter.username} · {formatRelativeTime(r.createdAt)}</span>
                  {r.status === 'open' && (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn-secondary" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => handleReportAction(r.id, 'dismissed')}>
                        <X size={13} /> Dismiss
                      </button>
                      {(r.targetType === 'post' || r.targetType === 'comment') && (
                        <button type="button" className="btn-primary" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => handleReportAction(r.id, 'resolved', true)}>
                          <Trash2 size={13} /> Delete {r.targetType}
                        </button>
                      )}
                      <button type="button" className="btn-secondary" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => handleReportAction(r.id, 'resolved')}>
                        <Check size={13} /> Resolve
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'users' && (
        <>
          <div className="search-box" style={{ marginBottom: 14 }}>
            <Search size={16} />
            <input className="search-input" placeholder="Search users…" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {users.map((u) => (
              <div key={u.id} className="side-card" style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 14px', flexWrap: 'wrap' }}>
                <button type="button" onClick={() => onOpenProfile(u.username)}>
                  <Avatar user={u} size={38} />
                </button>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <strong>{u.displayName}</strong>
                    {u.role === 'owner' && <span className="role-badge owner"><Crown size={11} /> Owner</span>}
                    {u.role === 'moderator' && <span className="role-badge mod"><Shield size={11} /> Mod</span>}
                    {u.isBanned && <span className="comment-tag Counter">Suspended</span>}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>
                    @{u.username} · {u.postCount} {u.postCount === 1 ? 'post' : 'posts'} · {u.followerCount} {u.followerCount === 1 ? 'follower' : 'followers'}
                  </div>
                </div>
                {u.role !== 'owner' && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    {isOwner && (
                      <button type="button" className="btn-secondary" style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => handleRoleToggle(u)}>
                        <Shield size={13} /> {u.role === 'moderator' ? 'Remove Mod' : 'Make Mod'}
                      </button>
                    )}
                    <button type="button" className={u.isBanned ? 'btn-primary' : 'btn-secondary'} style={{ padding: '5px 10px', fontSize: '0.75rem' }} onClick={() => handleBanToggle(u)}>
                      <Ban size={13} /> {u.isBanned ? 'Unban' : 'Suspend'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
