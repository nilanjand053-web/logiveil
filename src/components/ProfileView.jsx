import { useEffect, useState, useRef, useCallback } from 'react';
import {
  MapPin,
  Link as LinkIcon,
  Calendar,
  MessageCircle,
  UserPlus,
  UserCheck,
  Edit3,
  Plus,
  LogOut,
  X,
  ImagePlus,
  Lock,
  Crown,
  Shield,
  Flag,
  Ban,
  Trash2,
} from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { PostCard } from './PostCard.jsx';
import { api, COLOR_SWATCHES } from '../lib/constants.js';

export function ProfileView({
  username,
  currentUser,
  onAuthRequired,
  onUserUpdated,
  onLogout,
  onOpenComposer,
  onMessageUser,
  onOpenPost,
  onOpenCommunity,
  onOpenProfile,
  onHashtagClick,
  onReact,
  onBookmark,
  onVote,
  onEditPost,
  onDeletePost,
  onQuotePost,
  onReportPost,
  onReportUser,
  onShare,
  onShareCard,
  onOpenLightbox,
  showToast,
}) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('posts'); // 'posts' | 'media' | 'audio' | 'likes'
  const [posts, setPosts] = useState([]);
  const [showEdit, setShowEdit] = useState(false);
  const [showFollowModal, setShowFollowModal] = useState(null); // 'followers' | 'following' | null
  const [followList, setFollowList] = useState([]);

  const isMe = currentUser && profile && currentUser.id === profile.id;

  const loadProfile = useCallback(async () => {
    setLoading(true);
    try {
      const target = username || currentUser?.username;
      if (!target) return;
      const data = await api(`/api/users/${encodeURIComponent(target)}`);
      setProfile(data.user);
    } catch {
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [username, currentUser?.username]);

  const loadTabPosts = useCallback(async () => {
    if (!profile) return;
    const params = new URLSearchParams();
    if (tab === 'likes') {
      params.set('likedBy', profile.id);
    } else {
      params.set('author', profile.id);
      if (tab === 'media') params.set('mediaOnly', '1');
      if (tab === 'audio') params.set('tone', 'audio-only');
    }
    try {
      const data = await api(`/api/posts?${params.toString()}`);
      setPosts(data.posts || []);
    } catch {
      setPosts([]);
    }
  }, [profile, tab]);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  useEffect(() => {
    loadTabPosts();
  }, [loadTabPosts]);

  const handleFollowToggle = async () => {
    if (!currentUser) return onAuthRequired();
    try {
      const data = await api(`/api/users/${profile.id}/follow`, { method: 'POST' });
      setProfile(data.user);
      showToast(data.user.isFollowing ? `Following @${data.user.username}` : `Unfollowed @${data.user.username}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleBlockToggle = async () => {
    if (!currentUser) return onAuthRequired();
    try {
      const data = await api(`/api/users/${profile.id}/block`, { method: 'POST' });
      setProfile(data.user);
      showToast(data.blocked ? `Blocked @${data.user.username}` : `Unblocked @${data.user.username}`);
    } catch (err) {
      showToast(err.message);
    }
  };

  const openFollowList = async (kind) => {
    if (!profile) return;
    setShowFollowModal(kind);
    try {
      const data = await api(`/api/users/${profile.id}/${kind}`);
      setFollowList(data.users || []);
    } catch {
      setFollowList([]);
    }
  };

  if (loading) {
    return <div className="empty-state"><p className="empty-text" style={{ margin: 0 }}>Loading profile…</p></div>;
  }
  if (!profile) {
    return <div className="empty-state"><div className="empty-emoji">🔍</div><h3 className="empty-title">User not found</h3></div>;
  }

  return (
    <div>
      <div className="comm-hero">
        <div
          style={{
            height: 150,
            background: profile.bannerUrl
              ? `center/cover url(${profile.bannerUrl})`
              : `linear-gradient(135deg, ${profile.avatarColor}, #2563EB 60%, #FF7A1A 100%)`,
          }}
        />
        <div className="comm-hero-content">
          <div className="comm-hero-top">
            <div style={{ border: '4px solid var(--surface)', borderRadius: '50%' }}>
              <Avatar user={profile} size={78} />
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {isMe ? (
                <>
                  <button type="button" className="btn-secondary" onClick={() => setShowEdit(true)}>
                    <Edit3 size={15} /> Edit Profile
                  </button>
                  <button type="button" className="btn-primary" onClick={onOpenComposer}>
                    <Plus size={15} /> Post
                  </button>
                  <button type="button" className="icon-btn" title="Sign out" onClick={onLogout}>
                    <LogOut size={18} />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className={profile.isFollowing ? 'btn-secondary' : 'btn-primary'}
                    onClick={handleFollowToggle}
                  >
                    {profile.isFollowing ? <><UserCheck size={15} /> Following</> : <><UserPlus size={15} /> Follow</>}
                  </button>
                  <button type="button" className="btn-secondary" onClick={() => (currentUser ? onMessageUser(profile.id) : onAuthRequired())}>
                    <MessageCircle size={15} /> Message
                  </button>
                  <button type="button" className="icon-btn" title={profile.isBlocked ? 'Unblock user' : 'Block user'} onClick={handleBlockToggle} style={profile.isBlocked ? { color: 'var(--accent)' } : undefined}>
                    <Ban size={17} />
                  </button>
                  <button type="button" className="icon-btn" title="Report user" onClick={() => (currentUser ? onReportUser?.(profile) : onAuthRequired())}>
                    <Flag size={16} />
                  </button>
                </>
              )}
            </div>
          </div>

          <h1 className="page-title" style={{ fontSize: '1.65rem', display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {profile.displayName}
            {profile.role === 'owner' && <span className="role-badge owner"><Crown size={12} /> Owner</span>}
            {profile.role === 'moderator' && <span className="role-badge mod"><Shield size={12} /> Moderator</span>}
            {profile.referralCount > 0 && (
              <span className="role-badge mod">🔥 {profile.referralCount} {profile.referralCount === 1 ? 'Invite' : 'Invites'}</span>
            )}
          </h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--ink-faint)', fontWeight: 600, marginBottom: 8 }}>
            @{profile.username}
          </div>
          {profile.bio && <p style={{ margin: '0 0 10px', fontSize: '0.94rem', lineHeight: 1.5 }}>{profile.bio}</p>}

          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: '0.8rem', color: 'var(--ink-muted)', marginBottom: 12 }}>
            {profile.location && (
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <MapPin size={13} /> {profile.location}
              </span>
            )}
            {profile.website && (
              <a
                href={profile.website.startsWith('http') ? profile.website : `https://${profile.website}`}
                target="_blank"
                rel="noreferrer"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--blue)' }}
              >
                <LinkIcon size={13} /> {profile.website.replace(/^https?:\/\//, '')}
              </a>
            )}
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Calendar size={13} /> Joined {new Date(profile.createdAt).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 16, fontSize: '0.86rem' }}>
            <button type="button" onClick={() => openFollowList('following')}>
              <strong>{profile.followingCount}</strong> <span style={{ color: 'var(--ink-faint)' }}>Following</span>
            </button>
            <button type="button" onClick={() => openFollowList('followers')}>
              <strong>{profile.followerCount}</strong> <span style={{ color: 'var(--ink-faint)' }}>{profile.followerCount === 1 ? 'Follower' : 'Followers'}</span>
            </button>
            <span>
              <strong>{profile.postCount}</strong> <span style={{ color: 'var(--ink-faint)' }}>{profile.postCount === 1 ? 'Post' : 'Posts'}</span>
            </span>
          </div>

          {isMe && profile.referralCode && (
            <div style={{ marginTop: 14, padding: '10px 14px', borderRadius: 12, background: 'var(--bg)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.82rem' }}>
                <strong style={{ color: 'var(--purple)' }}>Invite Friends:</strong>{' '}
                <span style={{ color: 'var(--ink-muted)' }}>{window.location.origin}/?ref={profile.referralCode}</span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '5px 12px', fontSize: '0.76rem' }}
                onClick={() => {
                  const link = `${window.location.origin}/?ref=${profile.referralCode}`;
                  navigator.clipboard?.writeText(link).catch(() => {});
                  showToast('Personal invite link copied!');
                }}
              >
                Copy Invite Link
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="stream-tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={`feed-tab ${tab === 'posts' ? 'active' : ''}`} onClick={() => setTab('posts')}>Posts</button>
        <button type="button" className={`feed-tab ${tab === 'media' ? 'active' : ''}`} onClick={() => setTab('media')}>Media</button>
        <button type="button" className={`feed-tab ${tab === 'audio' ? 'active' : ''}`} onClick={() => setTab('audio')}>Voice Notes</button>
        <button type="button" className={`feed-tab ${tab === 'likes' ? 'active' : ''}`} onClick={() => setTab('likes')}>Reactions</button>
      </div>

      <div className="feed-list">
        {posts.length === 0 ? (
          <div className="empty-state">
            <div className="empty-emoji">✨</div>
            <p className="empty-text" style={{ margin: 0 }}>
              {tab === 'posts' ? 'No posts yet.' : `No ${tab} here yet.`}
            </p>
          </div>
        ) : (
          posts.map((p) => (
            <PostCard
              key={p.id}
              post={p}
              currentUser={currentUser}
              onOpenPost={onOpenPost}
              onOpenCommunity={onOpenCommunity}
              onOpenProfile={onOpenProfile}
              onHashtagClick={onHashtagClick}
              onReact={onReact}
              onBookmark={onBookmark}
              onVote={onVote}
              onEdit={onEditPost}
              onDelete={onDeletePost}
              onQuote={onQuotePost}
              onReport={onReportPost}
              onShare={onShare}
              onShareCard={onShareCard}
              onOpenLightbox={onOpenLightbox}
            />
          ))
        )}
      </div>

      {showEdit && isMe && (
        <EditProfileModal
          user={profile}
          onClose={() => setShowEdit(false)}
          onDeleted={() => {
            setShowEdit(false);
            onLogout?.();
          }}
          onSaved={(updated) => {
            setProfile(updated);
            onUserUpdated?.(updated);
            setShowEdit(false);
            showToast('Profile updated!');
          }}
        />
      )}

      {showFollowModal && (
        <div className="modal-backdrop" onClick={() => setShowFollowModal(null)}>
          <div className="modal-panel narrow" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title" style={{ textTransform: 'capitalize' }}>{showFollowModal}</h2>
              <button type="button" className="icon-btn" onClick={() => setShowFollowModal(null)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              {followList.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: 'var(--ink-faint)' }}>No users here yet.</div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {followList.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      className="user-pick-row"
                      onClick={() => {
                        setShowFollowModal(null);
                        onOpenProfile(u.username);
                      }}
                    >
                      <Avatar user={u} size={36} />
                      <div style={{ flex: 1, textAlign: 'left' }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{u.displayName}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>@{u.username}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function EditProfileModal({ user, onClose, onSaved, onDeleted }) {
  const [section, setSection] = useState('profile'); // 'profile' | 'security'
  const [displayName, setDisplayName] = useState(user.displayName);
  const [bio, setBio] = useState(user.bio || '');
  const [location, setLocation] = useState(user.location || '');
  const [website, setWebsite] = useState(user.website || '');
  const [avatarColor, setAvatarColor] = useState(user.avatarColor);
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(user.avatarUrl);
  const [bannerFile, setBannerFile] = useState(null);
  const [bannerPreview, setBannerPreview] = useState(user.bannerUrl);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const avRef = useRef(null);
  const bnRef = useRef(null);

  const saveProfile = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const fd = new FormData();
      fd.append('displayName', displayName);
      fd.append('bio', bio);
      fd.append('location', location);
      fd.append('website', website);
      fd.append('avatarColor', avatarColor);
      if (avatarFile) fd.append('avatar', avatarFile);
      if (bannerFile) fd.append('banner', bannerFile);
      const data = await api('/api/auth/profile', { method: 'PATCH', body: fd });
      onSaved(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    setError('');
    setMsg('');
    setSaving(true);
    try {
      await api('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setMsg('Password updated successfully!');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const deleteAccount = async (e) => {
    e.preventDefault();
    if (!window.confirm('Permanently delete your Logiveil account and all your posts & messages? This cannot be undone.')) return;
    setError('');
    setSaving(true);
    try {
      await api('/api/auth/account', {
        method: 'DELETE',
        body: JSON.stringify({ password: deletePassword }),
      });
      onDeleted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Edit profile" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Account Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
            <button type="button" className={`feed-tab ${section === 'profile' ? 'active' : ''}`} onClick={() => { setSection('profile'); setError(''); setMsg(''); }}>
              Profile
            </button>
            <button type="button" className={`feed-tab ${section === 'security' ? 'active' : ''}`} onClick={() => { setSection('security'); setError(''); setMsg(''); }}>
              <Lock size={13} style={{ marginRight: 5 }} /> Security
            </button>
          </div>

          {error && <div className="error-banner">{error}</div>}
          {msg && <div style={{ padding: '10px 14px', borderRadius: 12, background: 'var(--blue-soft)', color: 'var(--blue)', fontWeight: 600, fontSize: '0.86rem', marginBottom: 12 }}>{msg}</div>}

          {section === 'profile' ? (
            <form onSubmit={saveProfile}>
              <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border)', marginBottom: 16 }}>
                <div
                  style={{
                    height: 92,
                    background: bannerPreview
                      ? `center/cover url(${bannerPreview})`
                      : `linear-gradient(135deg, ${avatarColor}, #2563EB, #FF7A1A)`,
                    position: 'relative',
                  }}
                >
                  <button type="button" className="btn-secondary" style={{ position: 'absolute', right: 10, bottom: 10, padding: '5px 10px', fontSize: '0.74rem' }} onClick={() => bnRef.current?.click()}>
                    <ImagePlus size={13} /> Banner
                  </button>
                  <input ref={bnRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setBannerFile(f); setBannerPreview(URL.createObjectURL(f)); } }} />
                </div>
                <div style={{ padding: '0 14px 12px', display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ marginTop: -28, position: 'relative' }}>
                    <Avatar user={{ ...user, avatarColor, avatarUrl: avatarPreview }} size={60} />
                    <button
                      type="button"
                      className="preview-remove"
                      style={{ top: 'auto', bottom: -2, right: -2, background: 'var(--accent)' }}
                      onClick={() => avRef.current?.click()}
                      title="Upload profile photo"
                    >
                      <ImagePlus size={12} />
                    </button>
                    <input ref={avRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setAvatarFile(f); setAvatarPreview(URL.createObjectURL(f)); } }} />
                  </div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-faint)' }}>Upload a custom avatar or banner photo</span>
                </div>
              </div>

              <div className="field">
                <label className="field-label">Display Name</label>
                <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required maxLength={48} />
              </div>
              <div className="field">
                <label className="field-label">Bio</label>
                <textarea className="textarea" style={{ minHeight: 74 }} value={bio} onChange={(e) => setBio(e.target.value)} maxLength={240} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="field">
                  <label className="field-label">Location</label>
                  <input className="input" placeholder="City, Country" value={location} onChange={(e) => setLocation(e.target.value)} maxLength={60} />
                </div>
                <div className="field">
                  <label className="field-label">Website</label>
                  <input className="input" placeholder="yoursite.com" value={website} onChange={(e) => setWebsite(e.target.value)} maxLength={120} />
                </div>
              </div>
              <div className="field">
                <label className="field-label">Fallback Avatar Color</label>
                <div className="swatch-row">
                  {COLOR_SWATCHES.map((c) => (
                    <button key={c} type="button" className={`swatch ${avatarColor === c ? 'selected' : ''}`} style={{ background: c }} onClick={() => setAvatarColor(c)} />
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
                <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save Changes'}</button>
              </div>
            </form>
          ) : (
            <>
              <form onSubmit={changePassword}>
                <div className="field">
                  <label className="field-label">Current Password</label>
                  <input className="input" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required />
                </div>
                <div className="field">
                  <label className="field-label">New Password</label>
                  <input className="input" type="password" placeholder="At least 6 characters" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required />
                </div>
                <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Updating…' : 'Update Password'}</button>
              </form>

              <form onSubmit={deleteAccount} style={{ marginTop: 22, paddingTop: 18, borderTop: '1px solid var(--border)' }}>
                <div style={{ fontWeight: 700, color: 'var(--tone-critical)', fontSize: '0.9rem', marginBottom: 4 }}>Danger Zone — Delete Account</div>
                <p style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', margin: '0 0 10px' }}>
                  Permanently remove your profile, posts, comments, follows, and messages.
                </p>
                <div className="field">
                  <input className="input" type="password" placeholder="Confirm your password to delete" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} required />
                </div>
                <button type="submit" className="btn-secondary" style={{ borderColor: 'var(--tone-critical)', color: 'var(--tone-critical)' }} disabled={saving}>
                  <Trash2 size={14} /> Permanently Delete My Account
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
