import { useEffect, useMemo, useRef, useState } from 'react';
import { X, Heart, Reply, ImagePlus, Mic, Trash2, Send } from 'lucide-react';
import { PostCard } from './PostCard.jsx';
import { Avatar } from './Avatar.jsx';
import { WaveformPlayer } from './WaveformPlayer.jsx';
import { VoiceRecorder } from './VoiceRecorder.jsx';
import { RichText } from './RichText.jsx';
import { api, COMMENT_TAGS, formatRelativeTime } from '../lib/constants.js';

function ReplyBox({ postId, parentId = null, currentUser, onAuthRequired, onSubmitted, onCancel, placeholder }) {
  const [body, setBody] = useState('');
  const [toneTag, setToneTag] = useState('');
  const [image, setImage] = useState(null); // { file, url }
  const [showAudio, setShowAudio] = useState(false);
  const [audio, setAudio] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!currentUser) {
      onAuthRequired();
      return;
    }
    if (!body.trim() && !image && !audio) return;
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('body', body.trim());
      if (parentId) fd.append('parentId', parentId);
      if (toneTag) fd.append('toneTag', toneTag);
      if (image?.file) fd.append('image', image.file);
      if (audio?.file) {
        fd.append('audio', audio.file);
        fd.append('audioDuration', String(audio.duration || 0));
        fd.append('audioWaveform', JSON.stringify(audio.waveform || []));
      }
      const data = await api(`/api/posts/${postId}/comments`, { method: 'POST', body: fd });
      setBody('');
      setToneTag('');
      if (image?.url) URL.revokeObjectURL(image.url);
      setImage(null);
      setAudio(null);
      setShowAudio(false);
      onSubmitted(data.comment);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form className="comment-composer" onSubmit={handleSubmit} style={parentId ? { marginTop: 10, marginBottom: 4 } : undefined}>
      {error && <div className="error-banner" style={{ marginBottom: 0 }}>{error}</div>}
      <textarea
        className="textarea"
        style={{ minHeight: parentId ? 68 : 82, background: 'var(--surface)' }}
        placeholder={placeholder || 'Add a sharp counter-point, a joke, a photo, or a voice reply…'}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={2000}
      />

      {image && (
        <div style={{ position: 'relative', width: 120, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--border)' }}>
          <img src={image.url} alt="Reply preview" style={{ width: '100%', height: 84, objectFit: 'cover' }} />
          <button
            type="button"
            className="preview-remove"
            onClick={() => {
              URL.revokeObjectURL(image.url);
              setImage(null);
            }}
          >
            <X size={12} />
          </button>
        </div>
      )}

      {showAudio && <VoiceRecorder value={audio} onChange={setAudio} compact />}

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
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
          <button type="button" className="icon-btn" title="Attach image" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Record or upload voice reply"
            onClick={() => setShowAudio((v) => !v)}
            style={showAudio ? { color: 'var(--accent)', background: 'var(--accent-soft)' } : undefined}
          >
            <Mic size={16} />
          </button>
          <select
            className="select"
            style={{ width: 'auto', padding: '5px 10px', fontSize: '0.78rem', borderRadius: 99 }}
            value={toneTag}
            onChange={(e) => setToneTag(e.target.value)}
            aria-label="Reply tone"
          >
            {COMMENT_TAGS.map((tg) => (
              <option key={tg || 'none'} value={tg}>
                {tg ? `Tag: ${tg}` : 'No tag'}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {onCancel && (
            <button type="button" className="btn-ghost" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button type="submit" className="btn-primary" style={{ padding: '7px 14px', fontSize: '0.84rem' }} disabled={submitting || (!body.trim() && !image && !audio)}>
            <Send size={13} /> {submitting ? 'Sending…' : 'Reply'}
          </button>
        </div>
      </div>
    </form>
  );
}

function CommentBranch({
  node,
  childrenMap,
  postId,
  depth = 0,
  currentUser,
  onAuthRequired,
  onLike,
  onDelete,
  onAdded,
  onOpenLightbox,
  onOpenProfile,
  onHashtagClick,
}) {
  const [replyOpen, setReplyOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const kids = childrenMap.get(node.id) || [];
  const isOwner = currentUser && currentUser.id === node.author.id;

  return (
    <div className="comment-node">
      <div className="comment-rail">
        <Avatar user={node.author} size={depth === 0 ? 34 : 28} />
        {(kids.length > 0 || replyOpen) && (
          <div className="thread-line" onClick={() => setCollapsed((v) => !v)} title="Collapse thread" />
        )}
      </div>

      <div className="comment-content">
        <div className="comment-bubble">
          <div className="comment-meta">
            <strong style={{ color: 'var(--ink)' }}>{node.author.displayName}</strong>
            <span style={{ color: 'var(--ink-faint)' }}>@{node.author.username} · {formatRelativeTime(node.createdAt)}</span>
            {node.toneTag && <span className={`comment-tag ${node.toneTag}`}>{node.toneTag}</span>}
          </div>

          {!collapsed ? (
            <>
              {node.body && (
                <p className="comment-body">
                  <RichText text={node.body} onHashtagClick={onHashtagClick} onMentionClick={onOpenProfile} />
                </p>
              )}
              {node.imageUrl && (
                <img
                  src={node.imageUrl}
                  alt="Comment attachment"
                  className="comment-img"
                  onClick={() => onOpenLightbox?.(node.imageUrl)}
                />
              )}
              {node.audioUrl && (
                <WaveformPlayer
                  id={`cm-${node.id}`}
                  url={node.audioUrl}
                  title={`Voice reply by ${node.author.displayName}`}
                  subtitle="Comment audio"
                  durationSec={node.audioDuration}
                  waveform={node.audioWaveform}
                  compact
                />
              )}
            </>
          ) : (
            <button type="button" className="read-more-btn" onClick={() => setCollapsed(false)}>
              Expand thread ({kids.length + 1} comments)
            </button>
          )}
        </div>

        {!collapsed && (
          <>
            <div className="comment-actions">
              <button
                type="button"
                className={node.liked ? 'liked' : ''}
                onClick={() => onLike(node.id)}
              >
                <Heart size={13} fill={node.liked ? 'currentColor' : 'none'} />
                {node.likesCount > 0 ? node.likesCount : 'Like'}
              </button>
              {depth < 4 && (
                <button type="button" onClick={() => setReplyOpen((v) => !v)}>
                  <Reply size={13} /> Reply
                </button>
              )}
              {isOwner && (
                <button type="button" onClick={() => onDelete(node.id)}>
                  <Trash2 size={13} /> Delete
                </button>
              )}
            </div>

            {replyOpen && (
              <ReplyBox
                postId={postId}
                parentId={node.id}
                currentUser={currentUser}
                onAuthRequired={onAuthRequired}
                placeholder={`Reply to ${node.author.displayName}…`}
                onCancel={() => setReplyOpen(false)}
                onSubmitted={(c) => {
                  setReplyOpen(false);
                  onAdded(c);
                }}
              />
            )}

            {kids.map((child) => (
              <CommentBranch
                key={child.id}
                node={child}
                childrenMap={childrenMap}
                postId={postId}
                depth={depth + 1}
                currentUser={currentUser}
                onAuthRequired={onAuthRequired}
                onLike={onLike}
                onDelete={onDelete}
                onAdded={onAdded}
                onOpenLightbox={onOpenLightbox}
                onOpenProfile={onOpenProfile}
                onHashtagClick={onHashtagClick}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}

export function PostDetailModal({
  post,
  currentUser,
  onClose,
  onAuthRequired,
  onOpenCommunity,
  onOpenProfile,
  onHashtagClick,
  onReact,
  onBookmark,
  onVote,
  onEditPost,
  onDeletePost,
  onQuotePost,
  onShare,
  onShareCard,
  onOpenLightbox,
  onCommentCountChange,
}) {
  const [comments, setComments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState('top'); // 'top' | 'new'

  useEffect(() => {
    let active = true;
    setLoading(true);
    api(`/api/posts/${post.id}/comments`)
      .then((data) => {
        if (active) setComments(data.comments || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [post.id]);

  const { roots, childrenMap } = useMemo(() => {
    const map = new Map();
    const top = [];
    for (const c of comments) {
      if (c.parentId) {
        if (!map.has(c.parentId)) map.set(c.parentId, []);
        map.get(c.parentId).push(c);
      } else {
        top.push(c);
      }
    }
    if (sort === 'top') {
      top.sort((a, b) => b.likesCount - a.likesCount || b.createdAt - a.createdAt);
    } else {
      top.sort((a, b) => b.createdAt - a.createdAt);
    }
    return { roots: top, childrenMap: map };
  }, [comments, sort]);

  const handleLike = async (commentId) => {
    if (!currentUser) {
      onAuthRequired();
      return;
    }
    try {
      const data = await api(`/api/comments/${commentId}/like`, { method: 'POST' });
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? { ...c, liked: data.liked, likesCount: data.likesCount } : c))
      );
    } catch {}
  };

  const handleDelete = async (commentId) => {
    try {
      await api(`/api/comments/${commentId}`, { method: 'DELETE' });
      // Remove comment and descendants locally
      const removeIds = new Set([commentId]);
      let changed = true;
      while (changed) {
        changed = false;
        for (const c of comments) {
          if (c.parentId && removeIds.has(c.parentId) && !removeIds.has(c.id)) {
            removeIds.add(c.id);
            changed = true;
          }
        }
      }
      setComments((prev) => {
        const next = prev.filter((c) => !removeIds.has(c.id));
        onCommentCountChange(post.id, next.length);
        return next;
      });
    } catch {}
  };

  const handleAdded = (comment) => {
    setComments((prev) => {
      const next = [...prev, comment];
      onCommentCountChange(post.id, next.length);
      return next;
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel wide" role="dialog" aria-modal="true" aria-label={post.community ? `Discussion in c/${post.community.slug}` : 'Post discussion'} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span>{post.community ? post.community.icon : '💬'}</span>
            {post.community ? `Discussion in c/${post.community.slug}` : 'Discussion'}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <PostCard
            post={post}
            currentUser={currentUser}
            compact
            onOpenCommunity={(slug) => {
              onClose();
              onOpenCommunity(slug);
            }}
            onOpenProfile={(username) => {
              onClose();
              onOpenProfile?.(username);
            }}
            onHashtagClick={(tag) => {
              onClose();
              onHashtagClick?.(tag);
            }}
            onReact={onReact}
            onBookmark={onBookmark}
            onVote={onVote}
            onEdit={onEditPost ? (p) => { onClose(); onEditPost(p); } : undefined}
            onQuote={onQuotePost ? (p) => { onClose(); onQuotePost(p); } : undefined}
            onDelete={
              onDeletePost
                ? (id) => {
                    onDeletePost(id);
                    onClose();
                  }
                : undefined
            }
            onShare={onShare}
            onShareCard={onShareCard}
            onOpenLightbox={onOpenLightbox}
          />

          <div className="comments-section">
            <div className="comments-header">
              <h3 style={{ fontFamily: 'var(--font-display)', margin: 0, fontSize: '1.15rem' }}>
                Conversation ({comments.length})
              </h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`tone-pill ${sort === 'top' ? 'active' : ''}`}
                  onClick={() => setSort('top')}
                >
                  Top
                </button>
                <button
                  type="button"
                  className={`tone-pill ${sort === 'new' ? 'active' : ''}`}
                  onClick={() => setSort('new')}
                >
                  Newest
                </button>
              </div>
            </div>

            <ReplyBox
              postId={post.id}
              currentUser={currentUser}
              onAuthRequired={onAuthRequired}
              onSubmitted={handleAdded}
            />

            {loading ? (
              <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-faint)' }}>
                Loading conversation…
              </div>
            ) : roots.length === 0 ? (
              <div className="empty-state" style={{ padding: 28 }}>
                <div className="empty-emoji">💬</div>
                <p className="empty-text" style={{ margin: 0 }}>
                  No replies yet — drop the first thought, counter-argument, joke, or voice note!
                </p>
              </div>
            ) : (
              roots.map((node) => (
                <CommentBranch
                  key={node.id}
                  node={node}
                  childrenMap={childrenMap}
                  postId={post.id}
                  currentUser={currentUser}
                  onAuthRequired={onAuthRequired}
                  onLike={handleLike}
                  onDelete={handleDelete}
                  onAdded={handleAdded}
                  onOpenLightbox={onOpenLightbox}
                  onOpenProfile={(u) => { onClose(); onOpenProfile?.(u); }}
                  onHashtagClick={(t) => { onClose(); onHashtagClick?.(t); }}
                />
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
