import { useEffect, useState, useCallback } from 'react';
import { Plus, Users, Lock, Globe, KeyRound, MessageCircle, Copy, X, Trash2 } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { api, COLOR_SWATCHES, ICON_CHOICES } from '../lib/constants.js';

export function CreateGroupModal({ currentUser, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [icon, setIcon] = useState('👥');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [isPublic, setIsPublic] = useState(true);
  const [selectedIds, setSelectedIds] = useState([]);
  const [allUsers, setAllUsers] = useState([]);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api('/api/users')
      .then((d) => setAllUsers((d.users || []).filter((u) => u.id !== currentUser?.id)))
      .catch(() => {});
  }, [currentUser?.id]);

  const toggleUser = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const data = await api('/api/groups', {
        method: 'POST',
        body: JSON.stringify({ name, description, icon, color, isPublic, memberIds: selectedIds }),
      });
      onCreated(data.group);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" role="dialog" aria-modal="true" aria-label="Create a group" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Create a Group</h2>
          <button type="button" className="icon-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-banner">{error}</div>}

          <div style={{ display: 'flex', alignItems: 'center', gap: 14, padding: 14, borderRadius: 16, background: 'var(--bg)', border: '1px solid var(--border)', marginBottom: 16 }}>
            <div style={{ width: 52, height: 52, borderRadius: 15, background: color, display: 'grid', placeItems: 'center', fontSize: '1.6rem', flexShrink: 0 }}>
              {icon}
            </div>
            <div>
              <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.1rem' }}>
                {name || 'Your Group Name'}
              </div>
              <div style={{ fontSize: '0.76rem', color: 'var(--ink-faint)', display: 'flex', alignItems: 'center', gap: 5 }}>
                {isPublic ? <Globe size={12} /> : <Lock size={12} />}
                {isPublic ? 'Public group — anyone can discover & join' : 'Private group — invite code only'}
              </div>
            </div>
          </div>

          <div className="field">
            <label className="field-label">Group Name</label>
            <input className="input" placeholder="e.g. Late Night Crew" value={name} onChange={(e) => setName(e.target.value)} required maxLength={56} />
          </div>

          <div className="field">
            <label className="field-label">Description</label>
            <textarea className="textarea" style={{ minHeight: 74 }} placeholder="What is this group for?" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={320} />
          </div>

          <div className="field">
            <label className="field-label">Privacy</label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className={`tone-pill ${isPublic ? 'active' : ''}`} onClick={() => setIsPublic(true)}>
                <Globe size={14} /> Public
              </button>
              <button type="button" className={`tone-pill ${!isPublic ? 'active' : ''}`} onClick={() => setIsPublic(false)}>
                <Lock size={14} /> Private (Invite Code)
              </button>
            </div>
          </div>

          <div className="field">
            <label className="field-label">Color</label>
            <div className="swatch-row">
              {COLOR_SWATCHES.map((c) => (
                <button key={c} type="button" className={`swatch ${color === c ? 'selected' : ''}`} style={{ background: c }} onClick={() => setColor(c)} />
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label">Icon</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {ICON_CHOICES.map((em) => (
                <button key={em} type="button" className={`emoji-btn ${icon === em ? 'selected' : ''}`} onClick={() => setIcon(em)}>
                  {em}
                </button>
              ))}
            </div>
          </div>

          {allUsers.length > 0 && (
            <div className="field">
              <label className="field-label">Add Members ({selectedIds.length} selected)</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 170, overflowY: 'auto' }}>
                {allUsers.map((u) => {
                  const picked = selectedIds.includes(u.id);
                  return (
                    <button
                      key={u.id}
                      type="button"
                      className={`user-pick-row ${picked ? 'selected' : ''}`}
                      onClick={() => toggleUser(u.id)}
                    >
                      <Avatar user={u} size={32} />
                      <div style={{ flex: 1, textAlign: 'left' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.86rem' }}>{u.displayName}</div>
                        <div style={{ fontSize: '0.73rem', color: 'var(--ink-faint)' }}>@{u.username}</div>
                      </div>
                      <span style={{ fontSize: '0.78rem', fontWeight: 700, color: picked ? 'var(--accent)' : 'var(--ink-faint)' }}>
                        {picked ? '✓ Added' : '+ Add'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Creating…' : 'Create Group'}
          </button>
        </div>
      </form>
    </div>
  );
}

export function GroupsView({
  currentUser,
  onAuthRequired,
  onOpenCreateGroup,
  onOpenChat,
  showToast,
  refreshKey,
}) {
  const [tab, setTab] = useState('all'); // 'all' | 'mine'
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [inviteCode, setInviteCode] = useState('');
  const [codeError, setCodeError] = useState('');

  const loadGroups = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api(`/api/groups${tab === 'mine' ? '?mine=1' : ''}`);
      setGroups(data.groups || []);
    } catch {
      setGroups([]);
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => {
    loadGroups();
  }, [loadGroups, refreshKey]);

  const handleJoinCode = async (e) => {
    e.preventDefault();
    if (!currentUser) return onAuthRequired();
    setCodeError('');
    try {
      const data = await api('/api/groups/join-code', {
        method: 'POST',
        body: JSON.stringify({ code: inviteCode.trim() }),
      });
      setInviteCode('');
      showToast(`Joined "${data.group.name}"!`);
      loadGroups();
      onOpenChat(data.group.id);
    } catch (err) {
      setCodeError(err.message);
    }
  };

  const handleJoinToggle = async (groupId) => {
    if (!currentUser) return onAuthRequired();
    try {
      const data = await api(`/api/groups/${groupId}/join`, { method: 'POST' });
      setGroups((prev) => prev.map((g) => (g.id === groupId ? data.group : g)));
      showToast(data.group.joined ? `Joined "${data.group.name}"!` : `Left "${data.group.name}"`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleDelete = async (groupId) => {
    try {
      await api(`/api/groups/${groupId}`, { method: 'DELETE' });
      setGroups((prev) => prev.filter((g) => g.id !== groupId));
      showToast('Group deleted');
    } catch (err) {
      showToast(err.message);
    }
  };

  const copyCode = (code) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast(`Invite code ${code} copied!`);
  };

  return (
    <div>
      <div className="page-hero">
        <div>
          <h1 className="page-title">Groups</h1>
          <p className="page-subtitle">Create public clubs or private friend circles with built-in group chat &amp; voice notes.</p>
        </div>
        <button type="button" className="btn-primary" onClick={() => (currentUser ? onOpenCreateGroup() : onAuthRequired())}>
          <Plus size={17} /> Create Group
        </button>
      </div>

      {/* Join by invite code */}
      <form className="quick-composer" style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10 }} onSubmit={handleJoinCode}>
        <KeyRound size={18} style={{ color: 'var(--purple)' }} />
        <input
          className="input"
          style={{ flex: 1, minWidth: 180, textTransform: 'uppercase' }}
          placeholder="Have a private invite code? Paste it here…"
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value)}
        />
        <button type="submit" className="btn-secondary">Join by Code</button>
        {codeError && <div style={{ width: '100%', fontSize: '0.8rem', color: 'var(--tone-critical)', fontWeight: 600 }}>{codeError}</div>}
      </form>

      <div className="stream-tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={`feed-tab ${tab === 'all' ? 'active' : ''}`} onClick={() => setTab('all')}>
          All Groups
        </button>
        <button
          type="button"
          className={`feed-tab ${tab === 'mine' ? 'active' : ''}`}
          onClick={() => {
            if (!currentUser) return onAuthRequired();
            setTab('mine');
          }}
        >
          Your Groups
        </button>
      </div>

      {loading ? (
        <div className="empty-state"><p className="empty-text" style={{ margin: 0 }}>Loading groups…</p></div>
      ) : groups.length === 0 ? (
        <div className="empty-state">
          <div className="empty-emoji">👥</div>
          <h3 className="empty-title">No groups yet</h3>
          <p className="empty-text">Start the very first public hangout or private friend circle on Logiveil.</p>
          <button type="button" className="btn-primary" onClick={() => (currentUser ? onOpenCreateGroup() : onAuthRequired())}>
            <Plus size={16} /> Create first group
          </button>
        </div>
      ) : (
        <div className="comm-grid">
          {groups.map((g) => (
            <div key={g.id} className="comm-card">
              <div className="comm-card-banner" style={{ height: 74, background: `linear-gradient(135deg, ${g.color}, ${g.color}88)` }} />
              <div className="comm-card-body">
                <div className="comm-card-top">
                  <div className="comm-icon-lg" style={{ background: g.color }}>{g.icon}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {g.joined ? (
                      <button type="button" className="btn-primary" style={{ padding: '6px 12px', fontSize: '0.78rem' }} onClick={() => onOpenChat(g.id)}>
                        <MessageCircle size={13} /> Open Chat
                      </button>
                    ) : (
                      <button type="button" className="btn-secondary" style={{ padding: '6px 12px', fontSize: '0.78rem' }} onClick={() => handleJoinToggle(g.id)}>
                        Join
                      </button>
                    )}
                  </div>
                </div>
                <div>
                  <h3 className="comm-card-name" onClick={() => g.joined && onOpenChat(g.id)}>{g.name}</h3>
                  <div className="comm-card-slug" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    {g.isPublic ? <Globe size={11} /> : <Lock size={11} />}
                    {g.isPublic ? 'Public' : 'Private'}
                  </div>
                </div>
                <p className="comm-card-tagline">{g.description || 'Group chat & voice note space on Logiveil.'}</p>
                <div className="comm-card-footer">
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                    <Users size={13} /> {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {g.inviteCode && (
                      <button type="button" style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--purple)' }} onClick={() => copyCode(g.inviteCode)}>
                        <Copy size={12} /> {g.inviteCode}
                      </button>
                    )}
                    {currentUser && g.ownerId === currentUser.id && (
                      <button type="button" onClick={() => handleDelete(g.id)} title="Delete group" style={{ color: 'var(--tone-critical)' }}>
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
