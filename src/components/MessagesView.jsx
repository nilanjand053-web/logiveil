import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Send,
  ImagePlus,
  Mic,
  X,
  Plus,
  Copy,
  Users,
  Reply,
  Trash2,
  Search,
  ArrowLeft,
  MessageCircle,
  Lock,
  Globe,
} from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { WaveformPlayer } from './WaveformPlayer.jsx';
import { VoiceRecorder } from './VoiceRecorder.jsx';
import { api, formatRelativeTime } from '../lib/constants.js';

export function MessagesView({
  currentUser,
  initialConversationId,
  onClearInitial,
  onOpenCreateGroup,
  onOpenProfile,
  onOpenLightbox,
  onBadgesRefresh,
  showToast,
}) {
  const [conversations, setConversations] = useState([]);
  const [activeId, setActiveId] = useState(initialConversationId || null);
  const [messages, setMessages] = useState([]);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);

  // Composer state
  const [body, setBody] = useState('');
  const [image, setImage] = useState(null);
  const [audio, setAudio] = useState(null);
  const [showAudio, setShowAudio] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [sending, setSending] = useState(false);

  // New DM modal
  const [showNewDm, setShowNewDm] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [foundUsers, setFoundUsers] = useState([]);

  const streamRef = useRef(null);
  const fileRef = useRef(null);

  const activeConv = conversations.find((c) => c.id === activeId) || null;

  const loadConversations = useCallback(async () => {
    try {
      const data = await api('/api/conversations');
      setConversations(data.conversations || []);
      onBadgesRefresh?.();
    } catch {} finally {
      setLoadingList(false);
    }
  }, [onBadgesRefresh]);

  const loadMessages = useCallback(
    async (convId, quiet = false) => {
      if (!convId) return;
      if (!quiet) setLoadingMsgs(true);
      try {
        const data = await api(`/api/conversations/${convId}/messages`);
        setMessages(data.messages || []);
        onBadgesRefresh?.();
      } catch {} finally {
        if (!quiet) setLoadingMsgs(false);
      }
    },
    [onBadgesRefresh]
  );

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (initialConversationId) {
      setActiveId(initialConversationId);
      onClearInitial?.();
    }
  }, [initialConversationId, onClearInitial]);

  useEffect(() => {
    if (!activeId) return;
    loadMessages(activeId);
    const interval = setInterval(() => {
      loadMessages(activeId, true);
      loadConversations();
    }, 3500);
    return () => clearInterval(interval);
  }, [activeId, loadMessages, loadConversations]);

  useEffect(() => {
    if (streamRef.current) {
      streamRef.current.scrollTop = streamRef.current.scrollHeight;
    }
  }, [messages.length, activeId]);

  useEffect(() => {
    if (!showNewDm) return;
    const t = setTimeout(async () => {
      try {
        const data = await api(`/api/users?q=${encodeURIComponent(userSearch.trim())}`);
        setFoundUsers((data.users || []).filter((u) => u.id !== currentUser.id));
      } catch {}
    }, 150);
    return () => clearTimeout(t);
  }, [showNewDm, userSearch, currentUser.id]);

  const startDm = async (targetUserId) => {
    try {
      const data = await api('/api/conversations/dm', {
        method: 'POST',
        body: JSON.stringify({ userId: targetUserId }),
      });
      setShowNewDm(false);
      setUserSearch('');
      await loadConversations();
      setActiveId(data.conversation.id);
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleSend = async (e) => {
    e.preventDefault();
    if (!activeId || (!body.trim() && !image && !audio)) return;
    setSending(true);
    try {
      const fd = new FormData();
      fd.append('body', body.trim());
      if (replyTo?.id) fd.append('replyToId', replyTo.id);
      if (image?.file) fd.append('image', image.file);
      if (audio?.file) {
        fd.append('audio', audio.file);
        fd.append('audioDuration', String(audio.duration || 0));
        fd.append('audioWaveform', JSON.stringify(audio.waveform || []));
      }
      const data = await api(`/api/conversations/${activeId}/messages`, { method: 'POST', body: fd });
      setMessages((prev) => [...prev, data.message]);
      setBody('');
      if (image?.url) URL.revokeObjectURL(image.url);
      setImage(null);
      setAudio(null);
      setShowAudio(false);
      setReplyTo(null);
      loadConversations();
    } catch (err) {
      showToast(err.message);
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMsg = async (msgId) => {
    try {
      await api(`/api/messages/${msgId}`, { method: 'DELETE' });
      setMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (err) {
      showToast(err.message);
    }
  };

  const copyInvite = (code) => {
    navigator.clipboard?.writeText(code).catch(() => {});
    showToast(`Copied invite code: ${code}`);
  };

  return (
    <div className="messages-shell">
      {/* Left Conversation List */}
      <div className={`messages-list-pane ${activeId ? 'hide-on-mobile' : ''}`}>
        <div className="messages-list-header">
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '1.25rem', margin: 0 }}>Messages</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="icon-btn" title="New Group" onClick={onOpenCreateGroup}>
              <Users size={18} />
            </button>
            <button type="button" className="icon-btn" title="New Direct Message" onClick={() => setShowNewDm(true)}>
              <Plus size={19} />
            </button>
          </div>
        </div>

        <div className="conv-list">
          {loadingList ? (
            <div style={{ padding: 20, color: 'var(--ink-faint)', fontSize: '0.86rem', textAlign: 'center' }}>Loading chats…</div>
          ) : conversations.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center' }}>
              <div style={{ fontSize: '1.8rem', marginBottom: 6 }}>💬</div>
              <p style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', margin: '0 0 12px' }}>
                No conversations yet. Start a DM or create a group chat!
              </p>
              <div style={{ display: 'flex', gap: 6, justifyContent: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="btn-primary" style={{ padding: '7px 14px', fontSize: '0.8rem' }} onClick={() => setShowNewDm(true)}>
                  New DM
                </button>
                <button type="button" className="btn-secondary" style={{ padding: '7px 14px', fontSize: '0.8rem' }} onClick={onOpenCreateGroup}>
                  New Group
                </button>
              </div>
            </div>
          ) : (
            conversations.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`conv-item ${activeId === c.id ? 'active' : ''}`}
                onClick={() => setActiveId(c.id)}
              >
                {c.kind === 'group' ? (
                  <div className="comm-badge-dot" style={{ width: 42, height: 42, borderRadius: 13, background: c.color, fontSize: '1.25rem' }}>
                    {c.icon}
                  </div>
                ) : (
                  <Avatar user={c.otherUser || { displayName: c.name, avatarColor: c.color }} size={42} />
                )}
                <div className="conv-item-meta">
                  <div className="conv-item-top">
                    <span className="conv-item-name">{c.name}</span>
                    {c.lastMessage && <span className="conv-item-time">{formatRelativeTime(c.lastMessage.createdAt)}</span>}
                  </div>
                  <div className="conv-item-bottom">
                    <span className="conv-item-preview">
                      {c.lastMessage
                        ? c.lastMessage.body || (c.lastMessage.hasAudio ? '🎙️ Voice note' : '📷 Photo')
                        : c.kind === 'group'
                          ? `${c.memberCount} ${c.memberCount === 1 ? 'member' : 'members'} · Say hi!`
                          : 'Start chatting'}
                    </span>
                    {c.unreadCount > 0 && <span className="badge-pill">{c.unreadCount}</span>}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* Right Chat Thread */}
      <div className={`messages-chat-pane ${!activeId ? 'hide-on-mobile' : ''}`}>
        {!activeConv ? (
          <div className="chat-empty">
            <MessageCircle size={38} style={{ color: 'var(--purple)' }} />
            <h3 style={{ fontFamily: 'var(--font-display)', margin: '10px 0 4px' }}>Pick a conversation</h3>
            <p style={{ color: 'var(--ink-muted)', fontSize: '0.88rem', margin: '0 0 14px', maxWidth: 320 }}>
              Send text messages, photos, and live voice notes 1-on-1 or inside your groups.
            </p>
            <button type="button" className="btn-primary" onClick={() => setShowNewDm(true)}>
              <Plus size={16} /> Start a New Chat
            </button>
          </div>
        ) : (
          <>
            <div className="chat-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                <button type="button" className="icon-btn show-on-mobile-only" onClick={() => setActiveId(null)}>
                  <ArrowLeft size={18} />
                </button>
                {activeConv.kind === 'group' ? (
                  <div className="comm-badge-dot" style={{ width: 38, height: 38, borderRadius: 12, background: activeConv.color, fontSize: '1.15rem' }}>
                    {activeConv.icon}
                  </div>
                ) : (
                  <button type="button" onClick={() => activeConv.otherUser && onOpenProfile(activeConv.otherUser.username)}>
                    <Avatar user={activeConv.otherUser} size={38} />
                  </button>
                )}
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {activeConv.name}
                  </div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', display: 'flex', alignItems: 'center', gap: 6 }}>
                    {activeConv.kind === 'group' ? (
                      <>
                        {activeConv.isPublic ? <Globe size={11} /> : <Lock size={11} />}
                        {activeConv.memberCount} {activeConv.memberCount === 1 ? 'member' : 'members'}
                      </>
                    ) : (
                      `@${activeConv.otherUser?.username || ''}`
                    )}
                  </div>
                </div>
              </div>

              {activeConv.kind === 'group' && activeConv.inviteCode && (
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '5px 11px', fontSize: '0.75rem' }}
                  onClick={() => copyInvite(activeConv.inviteCode)}
                  title="Copy group invite code"
                >
                  <Copy size={13} /> Code: {activeConv.inviteCode}
                </button>
              )}
            </div>

            <div className="chat-stream" ref={streamRef}>
              {loadingMsgs ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-faint)' }}>Loading messages…</div>
              ) : messages.length === 0 ? (
                <div style={{ padding: 36, textAlign: 'center', color: 'var(--ink-faint)', fontSize: '0.88rem' }}>
                  Say hello! Drop a message, photo, or voice note below.
                </div>
              ) : (
                messages.map((m) => {
                  const mine = m.sender.id === currentUser.id;
                  return (
                    <div key={m.id} className={`chat-row ${mine ? 'mine' : ''}`}>
                      {!mine && (
                        <button type="button" onClick={() => onOpenProfile(m.sender.username)} style={{ alignSelf: 'flex-end' }}>
                          <Avatar user={m.sender} size={28} />
                        </button>
                      )}
                      <div className={`chat-bubble ${mine ? 'mine' : ''}`}>
                        {!mine && activeConv.kind === 'group' && (
                          <div style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--purple)', marginBottom: 2 }}>
                            {m.sender.displayName}
                          </div>
                        )}
                        {m.replyTo && (
                          <div className="chat-reply-quote">
                            <strong>{m.replyTo.senderName}:</strong> {m.replyTo.body}
                          </div>
                        )}
                        {m.body && <div className="chat-text">{m.body}</div>}
                        {m.imageUrl && (
                          <img
                            src={m.imageUrl}
                            alt="Chat attachment"
                            className="chat-img"
                            onClick={() => onOpenLightbox?.(m.imageUrl)}
                          />
                        )}
                        {m.audioUrl && (
                          <WaveformPlayer
                            id={`msg-${m.id}`}
                            url={m.audioUrl}
                            title={`Voice message from ${m.sender.displayName}`}
                            subtitle={activeConv.name}
                            durationSec={m.audioDuration}
                            waveform={m.audioWaveform}
                            compact
                          />
                        )}
                        <div className="chat-meta">
                          <span>{formatRelativeTime(m.createdAt)}</span>
                          <button type="button" onClick={() => setReplyTo(m)} title="Reply">
                            <Reply size={11} />
                          </button>
                          {mine && (
                            <button type="button" onClick={() => handleDeleteMsg(m.id)} title="Delete">
                              <Trash2 size={11} />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <form className="chat-composer" onSubmit={handleSend}>
              {replyTo && (
                <div className="chat-replying-bar">
                  <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    Replying to <strong>{replyTo.sender.displayName}</strong>: {replyTo.body || 'Media'}
                  </span>
                  <button type="button" onClick={() => setReplyTo(null)}>
                    <X size={14} />
                  </button>
                </div>
              )}

              {image && (
                <div style={{ position: 'relative', width: 96, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
                  <img src={image.url} alt="Preview" style={{ width: '100%', height: 68, objectFit: 'cover' }} />
                  <button type="button" className="preview-remove" onClick={() => { URL.revokeObjectURL(image.url); setImage(null); }}>
                    <X size={12} />
                  </button>
                </div>
              )}

              {showAudio && <VoiceRecorder value={audio} onChange={setAudio} compact />}

              <div className="chat-input-row">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setImage({ file: f, url: URL.createObjectURL(f) });
                  }}
                />
                <button type="button" className="icon-btn" onClick={() => fileRef.current?.click()} title="Send photo">
                  <ImagePlus size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setShowAudio((v) => !v)}
                  title="Send voice note"
                  style={showAudio ? { color: 'var(--accent)', background: 'var(--accent-soft)' } : undefined}
                >
                  <Mic size={18} />
                </button>
                <input
                  className="input"
                  style={{ borderRadius: 99, padding: '10px 16px' }}
                  placeholder="Write a message…"
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={2000}
                />
                <button type="submit" className="btn-primary" style={{ padding: '10px 16px' }} disabled={sending || (!body.trim() && !image && !audio)}>
                  <Send size={16} />
                </button>
              </div>
            </form>
          </>
        )}
      </div>

      {/* New DM User Picker Modal */}
      {showNewDm && (
        <div className="modal-backdrop" onClick={() => setShowNewDm(false)}>
          <div className="modal-panel narrow" role="dialog" aria-modal="true" aria-label="Start new message" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="modal-title">New Direct Message</h2>
              <button type="button" className="icon-btn" onClick={() => setShowNewDm(false)}>
                <X size={20} />
              </button>
            </div>
            <div className="modal-body">
              <div className="search-box" style={{ marginBottom: 14 }}>
                <Search size={15} />
                <input
                  className="search-input"
                  placeholder="Search people by name or @username…"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  autoFocus
                />
              </div>
              {foundUsers.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-faint)', fontSize: '0.86rem' }}>
                  No other members found yet. Invite a friend to join Logiveil!
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {foundUsers.map((u) => (
                    <button key={u.id} type="button" className="user-pick-row" onClick={() => startDm(u.id)}>
                      <Avatar user={u} size={38} />
                      <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{u.displayName}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-faint)' }}>@{u.username}</div>
                      </div>
                      <span className="btn-secondary" style={{ padding: '5px 12px', fontSize: '0.76rem' }}>Message</span>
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
