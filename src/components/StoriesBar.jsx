import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Plus,
  X,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Eye,
  Volume2,
  VolumeX,
  Send,
  ImagePlus,
  Film,
  Type,
  Pause,
  Play,
} from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { api, formatRelativeTime } from '../lib/constants.js';

const STORY_BACKGROUNDS = {
  'purple-blue': 'linear-gradient(155deg, #4C1D95 0%, #1D4ED8 58%, #07070F 100%)',
  'phoenix': 'linear-gradient(155deg, #7C3AED 0%, #2563EB 52%, #FF7A1A 100%)',
  'sunset': 'linear-gradient(155deg, #EA580C 0%, #9333EA 58%, #1E1B4B 100%)',
  'midnight': 'linear-gradient(155deg, #07070B 0%, #1E1B4B 55%, #0F172A 100%)',
  'electric': 'linear-gradient(155deg, #0284C7 0%, #4F46E5 55%, #7E22CE 100%)',
};

export function CreateStoryModal({ onClose, onCreated }) {
  const [mode, setMode] = useState('text'); // 'text' | 'image' | 'video'
  const [caption, setCaption] = useState('');
  const [bgStyle, setBgStyle] = useState('phoenix');
  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef(null);

  const pickFile = (e, expected) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > 25 * 1024 * 1024) {
      setError('File is larger than 25 MB. Please choose a shorter clip or smaller image.');
      return;
    }
    if (expected === 'video' && !f.type.startsWith('video/')) {
      setError('Please pick a video file (MP4, WebM, MOV).');
      return;
    }
    if (expected === 'image' && !f.type.startsWith('image/')) {
      setError('Please pick an image file.');
      return;
    }
    setError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(f);
    setPreviewUrl(URL.createObjectURL(f));
    setMode(expected);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file && !caption.trim()) {
      setError('Write a caption or upload a photo/video.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('caption', caption.trim());
      fd.append('bgStyle', bgStyle);
      if (file) fd.append('media', file);
      await api('/api/stories', { method: 'POST', body: fd });
      onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel narrow" role="dialog" aria-modal="true" aria-label="Create 24-hour story" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Add to Your Story</h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-body">
          {error && <div className="error-banner">{error}</div>}

          <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
            <button type="button" className={`feed-tab ${mode === 'text' ? 'active' : ''}`} style={{ flex: 1, fontSize: '0.82rem' }} onClick={() => { setMode('text'); setFile(null); if (previewUrl) URL.revokeObjectURL(previewUrl); setPreviewUrl(null); }}>
              <Type size={13} style={{ marginRight: 4 }} /> Text
            </button>
            <button type="button" className={`feed-tab ${mode === 'image' ? 'active' : ''}`} style={{ flex: 1, fontSize: '0.82rem' }} onClick={() => fileRef.current?.click()}>
              <ImagePlus size={13} style={{ marginRight: 4 }} /> Photo
            </button>
            <button type="button" className={`feed-tab ${mode === 'video' ? 'active' : ''}`} style={{ flex: 1, fontSize: '0.82rem' }} onClick={() => { setMode('video'); setTimeout(() => fileRef.current?.click(), 0); }}>
              <Film size={13} style={{ marginRight: 4 }} /> Video
            </button>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept={mode === 'video' ? 'video/*' : 'image/*,video/*'}
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              pickFile(e, f.type.startsWith('video/') ? 'video' : 'image');
            }}
          />

          {/* Live 9:16 mini preview */}
          <div
            className="story-preview-box"
            style={{
              background: file ? '#07070B' : STORY_BACKGROUNDS[bgStyle] || STORY_BACKGROUNDS.phoenix,
            }}
          >
            {file && mode === 'image' && (
              <img src={previewUrl} alt="Story preview" className="story-preview-media" />
            )}
            {file && mode === 'video' && (
              <video src={previewUrl} className="story-preview-media" controls playsInline muted />
            )}
            {!file && (
              <div className="story-preview-text">
                {caption || 'Share a moment, thought, or update — vanishes in 24h ✨'}
              </div>
            )}
            {file && caption && (
              <div className="story-preview-caption-overlay">{caption}</div>
            )}
          </div>

          {!file && (
            <div className="field" style={{ marginTop: 12 }}>
              <label className="field-label">Card Background</label>
              <div className="swatch-row">
                {Object.entries(STORY_BACKGROUNDS).map(([key, grad]) => (
                  <button
                    key={key}
                    type="button"
                    className={`swatch ${bgStyle === key ? 'selected' : ''}`}
                    style={{ background: grad, width: 34, height: 34 }}
                    onClick={() => setBgStyle(key)}
                    title={key}
                  />
                ))}
              </div>
            </div>
          )}

          <div className="field" style={{ marginTop: 12, marginBottom: 0 }}>
            <input
              className="input"
              placeholder={file ? 'Add a caption (optional)…' : 'Write your story text…'}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              maxLength={320}
            />
            <div style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>
              {file ? 'Supports photos & videos up to 25 MB · ' : ''}Visible for 24 hours
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Sharing…' : 'Share Story'}
          </button>
        </div>
      </form>
    </div>
  );
}

function StoryViewer({ groups, startGroupIdx, currentUser, onClose, onDeleted, onViewed, onOpenProfile, onReplyDm, showToast }) {
  const [gIdx, setGIdx] = useState(startGroupIdx);
  const [sIdx, setSIdx] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [progress, setProgress] = useState(0);
  const [replyText, setReplyText] = useState('');
  const videoRef = useRef(null);

  const group = groups[gIdx];
  const story = group?.stories?.[sIdx];
  const isOwner = currentUser && group?.author?.id === currentUser.id;
  const canDelete = isOwner || (currentUser && (currentUser.role === 'owner' || currentUser.role === 'moderator'));

  const goNext = useCallback(() => {
    if (!group) return onClose();
    if (sIdx < group.stories.length - 1) {
      setSIdx((i) => i + 1);
      setProgress(0);
    } else if (gIdx < groups.length - 1) {
      setGIdx((g) => g + 1);
      setSIdx(0);
      setProgress(0);
    } else {
      onClose();
    }
  }, [group, sIdx, gIdx, groups.length, onClose]);

  const goPrev = useCallback(() => {
    if (sIdx > 0) {
      setSIdx((i) => i - 1);
      setProgress(0);
    } else if (gIdx > 0) {
      const prevG = groups[gIdx - 1];
      setGIdx((g) => g - 1);
      setSIdx(Math.max(0, prevG.stories.length - 1));
      setProgress(0);
    }
  }, [sIdx, gIdx, groups]);

  useEffect(() => {
    if (!story) return;
    setProgress(0);
    if (currentUser && !story.viewed && !isOwner) {
      api(`/api/stories/${story.id}/view`, { method: 'POST' })
        .then(() => onViewed?.(story.id))
        .catch(() => {});
    }
  }, [story?.id]);

  // Auto-advance timer for text & image stories
  useEffect(() => {
    if (!story || story.kind === 'video' || paused) return;
    const durationMs = 5500;
    const step = 50;
    const timer = setInterval(() => {
      setProgress((p) => {
        const next = p + (step / durationMs) * 100;
        if (next >= 100) {
          goNext();
          return 0;
        }
        return next;
      });
    }, step);
    return () => clearInterval(timer);
  }, [story?.id, story?.kind, paused, goNext]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') goNext();
      if (e.key === 'ArrowLeft') goPrev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, goNext, goPrev]);

  if (!group || !story) return null;

  const handleDelete = async () => {
    try {
      await api(`/api/stories/${story.id}`, { method: 'DELETE' });
      showToast('Story deleted');
      onDeleted?.();
      onClose();
    } catch (err) {
      showToast(err.message);
    }
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim()) return;
    try {
      await onReplyDm?.(group.author.id, replyText.trim());
      setReplyText('');
      showToast(`Replied to ${group.author.displayName}!`);
    } catch (err) {
      showToast(err.message);
    }
  };

  return (
    <div className="story-viewer-backdrop" onClick={onClose}>
      <div className="story-viewer-card" style={{ background: story.kind === 'text' ? STORY_BACKGROUNDS[story.bgStyle] || STORY_BACKGROUNDS.phoenix : '#07070B' }} onClick={(e) => e.stopPropagation()}>
        {/* Top segmented progress bars */}
        <div className="story-progress-row">
          {group.stories.map((st, idx) => (
            <div key={st.id} className="story-progress-track">
              <div
                className="story-progress-fill"
                style={{ width: idx < sIdx ? '100%' : idx === sIdx ? `${progress}%` : '0%' }}
              />
            </div>
          ))}
        </div>

        {/* Header */}
        <div className="story-viewer-header">
          <button type="button" style={{ display: 'flex', alignItems: 'center', gap: 9, color: '#fff' }} onClick={() => { onClose(); onOpenProfile(group.author.username); }}>
            <Avatar user={group.author} size={34} />
            <div style={{ textAlign: 'left' }}>
              <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>{group.author.displayName}</div>
              <div style={{ fontSize: '0.72rem', opacity: 0.78 }}>{formatRelativeTime(story.createdAt)}</div>
            </div>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={() => { setPaused((v) => !v); if (videoRef.current) { if (!paused) videoRef.current.pause(); else videoRef.current.play().catch(() => {}); } }}>
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </button>
            {story.kind === 'video' && (
              <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={() => setMuted((m) => !m)}>
                {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </button>
            )}
            {canDelete && (
              <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={handleDelete} title="Delete story">
                <Trash2 size={17} />
              </button>
            )}
            <button type="button" className="icon-btn" style={{ color: '#fff' }} onClick={onClose}>
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Story Content */}
        <div className="story-viewer-stage">
          {story.kind === 'image' && <img src={story.mediaUrl} alt={story.caption || 'Story'} className="story-viewer-media" />}
          {story.kind === 'video' && (
            <video
              ref={videoRef}
              src={story.mediaUrl}
              className="story-viewer-media"
              autoPlay
              playsInline
              muted={muted}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) setProgress((v.currentTime / v.duration) * 100);
              }}
              onEnded={goNext}
            />
          )}
          {story.kind === 'text' && (
            <div className="story-viewer-text">{story.caption}</div>
          )}

          {/* Left / Right tap zones */}
          <button type="button" className="story-tap-zone left" onClick={goPrev} aria-label="Previous story" />
          <button type="button" className="story-tap-zone right" onClick={goNext} aria-label="Next story" />
        </div>

        {story.kind !== 'text' && story.caption && (
          <div className="story-viewer-caption">{story.caption}</div>
        )}

        {/* Footer */}
        <div className="story-viewer-footer">
          {isOwner ? (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: '#fff', fontSize: '0.82rem', fontWeight: 700, opacity: 0.9 }}>
              <Eye size={15} /> {story.viewCount} {story.viewCount === 1 ? 'view' : 'views'}
            </div>
          ) : currentUser ? (
            <form onSubmit={handleSendReply} style={{ display: 'flex', gap: 8, width: '100%' }}>
              <input
                className="input"
                style={{ flex: 1, borderRadius: 99, background: 'rgba(10,10,18,0.68)', color: '#fff', borderColor: 'rgba(255,255,255,0.28)' }}
                placeholder={`Reply to ${group.author.displayName}…`}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onFocus={() => setPaused(true)}
                onBlur={() => setPaused(false)}
              />
              <button type="submit" className="btn-primary" style={{ padding: '8px 14px' }}>
                <Send size={15} />
              </button>
            </form>
          ) : null}
        </div>

        {gIdx > 0 && (
          <button type="button" className="story-nav-arrow left" onClick={goPrev} aria-label="Previous user">
            <ChevronLeft size={22} />
          </button>
        )}
        {gIdx < groups.length - 1 && (
          <button type="button" className="story-nav-arrow right" onClick={goNext} aria-label="Next user">
            <ChevronRight size={22} />
          </button>
        )}
      </div>
    </div>
  );
}

export function StoriesBar({ currentUser, onAuthRequired, onOpenProfile, onReplyDm, showToast }) {
  const [groups, setGroups] = useState([]);
  const [showCreate, setShowCreate] = useState(false);
  const [viewerIdx, setViewerIdx] = useState(null);

  const loadStories = useCallback(async () => {
    try {
      const data = await api('/api/stories');
      setGroups(data.storyGroups || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadStories();
  }, [loadStories, currentUser?.id]);

  const markViewed = (storyId) => {
    setGroups((prev) =>
      prev.map((g) => {
        const stories = g.stories.map((s) => (s.id === storyId ? { ...s, viewed: true } : s));
        return { ...g, stories, hasUnseen: stories.some((s) => !s.viewed) };
      })
    );
  };

  return (
    <>
      <div className="stories-bar">
        <button
          type="button"
          className="story-bubble"
          onClick={() => (currentUser ? setShowCreate(true) : onAuthRequired())}
        >
          <div className="story-ring add-ring">
            <Avatar user={currentUser || { displayName: '+', avatarColor: '#2563EB' }} size={54} />
            <span className="story-add-plus"><Plus size={13} /></span>
          </div>
          <span className="story-label">Your Story</span>
        </button>

        {groups.map((g, idx) => (
          <button key={g.author.id} type="button" className="story-bubble" onClick={() => setViewerIdx(idx)}>
            <div className={`story-ring ${g.hasUnseen ? 'unseen' : 'seen'}`}>
              <Avatar user={g.author} size={54} />
            </div>
            <span className="story-label">
              {currentUser && g.author.id === currentUser.id ? 'You' : g.author.displayName.split(' ')[0]}
            </span>
          </button>
        ))}
      </div>

      {showCreate && (
        <CreateStoryModal
          onClose={() => setShowCreate(false)}
          onCreated={() => {
            setShowCreate(false);
            loadStories();
            showToast('Story shared for 24 hours!');
          }}
        />
      )}

      {viewerIdx !== null && (
        <StoryViewer
          groups={groups}
          startGroupIdx={viewerIdx}
          currentUser={currentUser}
          onClose={() => setViewerIdx(null)}
          onDeleted={loadStories}
          onViewed={markViewed}
          onOpenProfile={onOpenProfile}
          onReplyDm={onReplyDm}
          showToast={showToast}
        />
      )}
    </>
  );
}
