import { useState, useRef } from 'react';
import { X, ImagePlus, Mic, BarChart3, ShieldAlert, Plus, Trash2, Film } from 'lucide-react';
import { VoiceRecorder } from './VoiceRecorder.jsx';
import { Avatar } from './Avatar.jsx';
import { TONES, api } from '../lib/constants.js';

export function ComposerModal({
  communities,
  defaultCommunityId = '',
  defaultTone = 'thought',
  defaultTitle = '',
  defaultBody = '',
  openAudioInitially = false,
  quotePost = null,
  editPost = null,
  onClose,
  onSaved,
}) {
  const isEditing = Boolean(editPost);
  const [communityId, setCommunityId] = useState(defaultCommunityId || '');
  const [tone, setTone] = useState(editPost?.tone || defaultTone);
  const [title, setTitle] = useState(editPost?.title || defaultTitle || '');
  const [body, setBody] = useState(editPost?.body || defaultBody || '');
  const [images, setImages] = useState([]);
  const [video, setVideo] = useState(null); // { file, previewUrl }
  const [showAudio, setShowAudio] = useState(openAudioInitially || defaultTone === 'audio');
  const [audio, setAudio] = useState(null);
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(['', '']);
  const [showSpoiler, setShowSpoiler] = useState(false);
  const [spoilerNote, setSpoilerNote] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const imgInputRef = useRef(null);
  const vidInputRef = useRef(null);

  const selectedTone = TONES.find((t) => t.id === tone) || TONES[0];

  const handleAddImages = (files) => {
    const valid = Array.from(files || []).filter((f) => f.type.startsWith('image/'));
    if (!valid.length) return;
    const room = Math.max(0, 4 - images.length);
    setImages((prev) => [
      ...prev,
      ...valid.slice(0, room).map((file) => ({ file, previewUrl: URL.createObjectURL(file) })),
    ]);
  };

  const removeImage = (idx) => {
    setImages((prev) => {
      if (prev[idx]?.previewUrl) URL.revokeObjectURL(prev[idx].previewUrl);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (isEditing) {
        const data = await api(`/api/posts/${editPost.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ title: title.trim(), body: body.trim() }),
        });
        onSaved(data.post, true);
        return;
      }

      if (!title.trim() && !body.trim() && images.length === 0 && !audio && !video && !quotePost) {
        setError('Write something or attach a photo, video, or audio note first.');
        setSubmitting(false);
        return;
      }

      const fd = new FormData();
      if (communityId) fd.append('communityId', communityId);
      fd.append('tone', tone);
      fd.append('title', title.trim());
      fd.append('body', body.trim());
      if (quotePost?.id) fd.append('quotePostId', quotePost.id);
      if (showSpoiler && spoilerNote.trim()) fd.append('spoilerNote', spoilerNote.trim());
      for (const item of images) fd.append('images', item.file);
      if (video?.file) fd.append('video', video.file);
      if (audio?.file) {
        fd.append('audio', audio.file);
        fd.append('audioDuration', String(audio.duration || 0));
        fd.append('audioWaveform', JSON.stringify(audio.waveform || []));
      }
      if (showPoll) {
        const clean = pollOptions.map((o) => o.trim()).filter(Boolean);
        if (clean.length >= 2) fd.append('pollOptions', JSON.stringify(clean));
      }
      const data = await api('/api/posts', { method: 'POST', body: fd });
      onSaved(data.post, false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" role="dialog" aria-modal="true" aria-label={isEditing ? 'Edit post' : 'Start a conversation'} onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">{isEditing ? 'Edit Post' : quotePost ? 'Quote Repost' : 'Start a Conversation'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-banner">{error}</div>}

          {!isEditing && (
            <>
              <div className="field">
                <label className="field-label">Where should this live?</label>
                <select className="select" value={communityId} onChange={(e) => setCommunityId(e.target.value)}>
                  <option value="">🌐 Everyone (Public Home Feed)</option>
                  {communities.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.icon} c/{c.slug} — {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label className="field-label">Conversation vibe</label>
                <div className="tone-picker">
                  {TONES.map((t) => {
                    const selected = tone === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        className={`tone-choice ${selected ? 'selected' : ''}`}
                        style={selected ? { color: t.color, background: t.bg, borderColor: t.color } : undefined}
                        onClick={() => {
                          setTone(t.id);
                          if (t.id === 'audio') setShowAudio(true);
                        }}
                      >
                        <span>{t.emoji}</span> {t.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <div className="field">
            <input
              className="input"
              placeholder="Headline or title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={140}
              style={{ fontFamily: 'var(--font-display)', fontSize: '1.08rem', fontWeight: 600 }}
            />
          </div>

          <div className="field">
            <textarea
              className="textarea"
              placeholder={selectedTone.prompt}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={5000}
              style={{ minHeight: 130 }}
            />
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--ink-faint)' }}>
              <span>Use #hashtags and @mentions to connect conversations</span>
              <span>{body.length} / 5000</span>
            </div>
          </div>

          {quotePost && (
            <div className="quote-card" style={{ marginBottom: 14 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Avatar user={quotePost.author} size={20} />
                <strong style={{ fontSize: '0.8rem' }}>{quotePost.author.displayName}</strong>
                <span style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>@{quotePost.author.username}</span>
              </div>
              {quotePost.title && <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{quotePost.title}</div>}
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{quotePost.body}</div>
            </div>
          )}

          {!isEditing && (
            <>
              <input
                ref={imgInputRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => {
                  handleAddImages(e.target.files);
                  e.target.value = '';
                }}
              />

              {images.length > 0 && (
                <div className="field">
                  <div className="preview-strip">
                    {images.map((item, idx) => (
                      <div key={idx} className="preview-thumb">
                        <img src={item.previewUrl} alt={`Upload ${idx + 1}`} />
                        <button type="button" className="preview-remove" onClick={() => removeImage(idx)} aria-label="Remove image">
                          <X size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {showAudio && (
                <div className="field">
                  <label className="field-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Audio / Voice Note</span>
                    {!audio && (
                      <button type="button" style={{ color: 'var(--ink-faint)', fontSize: '0.75rem' }} onClick={() => setShowAudio(false)}>
                        Hide
                      </button>
                    )}
                  </label>
                  <VoiceRecorder value={audio} onChange={setAudio} />
                </div>
              )}

              {showPoll && (
                <div className="field">
                  <label className="field-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Poll Options</span>
                    <button type="button" style={{ color: 'var(--ink-faint)', fontSize: '0.75rem' }} onClick={() => setShowPoll(false)}>
                      Remove poll
                    </button>
                  </label>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {pollOptions.map((opt, idx) => (
                      <div key={idx} style={{ display: 'flex', gap: 6 }}>
                        <input
                          className="input"
                          placeholder={`Option ${idx + 1}`}
                          value={opt}
                          maxLength={90}
                          onChange={(e) => {
                            const next = [...pollOptions];
                            next[idx] = e.target.value;
                            setPollOptions(next);
                          }}
                        />
                        {pollOptions.length > 2 && (
                          <button type="button" className="icon-btn" onClick={() => setPollOptions(pollOptions.filter((_, i) => i !== idx))}>
                            <Trash2 size={15} />
                          </button>
                        )}
                      </div>
                    ))}
                    {pollOptions.length < 4 && (
                      <button type="button" className="btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setPollOptions([...pollOptions, ''])}>
                        <Plus size={14} /> Add option
                      </button>
                    )}
                  </div>
                </div>
              )}

              {showSpoiler && (
                <div className="field">
                  <label className="field-label" style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Spoiler / Content Note</span>
                    <button type="button" style={{ color: 'var(--ink-faint)', fontSize: '0.75rem' }} onClick={() => { setShowSpoiler(false); setSpoilerNote(''); }}>
                      Remove
                    </button>
                  </label>
                  <input className="input" placeholder="e.g. Spoilers for Season 2 finale" value={spoilerNote} onChange={(e) => setSpoilerNote(e.target.value)} maxLength={120} />
                </div>
              )}

              <input
                ref={vidInputRef}
                type="file"
                accept="video/*"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  if (f.size > 25 * 1024 * 1024) {
                    setError('Video must be 25 MB or smaller.');
                    return;
                  }
                  setError('');
                  if (video?.previewUrl) URL.revokeObjectURL(video.previewUrl);
                  setVideo({ file: f, previewUrl: URL.createObjectURL(f) });
                }}
              />

              {video && (
                <div className="field">
                  <div style={{ position: 'relative', borderRadius: 14, overflow: 'hidden', border: '1px solid var(--border)', background: '#07070B' }}>
                    <video src={video.previewUrl} controls playsInline style={{ width: '100%', maxHeight: 280, display: 'block' }} />
                    <button
                      type="button"
                      className="preview-remove"
                      onClick={() => { URL.revokeObjectURL(video.previewUrl); setVideo(null); }}
                      aria-label="Remove video"
                    >
                      <X size={14} />
                    </button>
                  </div>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', paddingTop: 4 }}>
                <button type="button" className="btn-secondary" disabled={images.length >= 4} onClick={() => imgInputRef.current?.click()}>
                  <ImagePlus size={15} /> Photos ({images.length}/4)
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => vidInputRef.current?.click()}
                  style={video ? { borderColor: 'var(--blue)', color: 'var(--blue)' } : undefined}
                >
                  <Film size={15} /> {video ? 'Change Video' : 'Video'}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowAudio((v) => !v)}
                  style={showAudio ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                >
                  <Mic size={15} /> Voice / Audio
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowPoll((v) => !v)}
                  style={showPoll ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                >
                  <BarChart3 size={15} /> Poll
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowSpoiler((v) => !v)}
                  style={showSpoiler ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}
                >
                  <ShieldAlert size={15} /> Content Note
                </button>
              </div>
            </>
          )}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Saving…' : isEditing ? 'Save Changes' : 'Publish to Logiveil'}
          </button>
        </div>
      </form>
    </div>
  );
}
