import { useState, useRef } from 'react';
import { X, ImagePlus, Plus, Trash2 } from 'lucide-react';
import { api, COMMUNITY_CATEGORIES, COLOR_SWATCHES, ICON_CHOICES } from '../lib/constants.js';

export function CreateCommunityModal({ onClose, onCreated }) {
  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Ideas & Debate');
  const [color, setColor] = useState(COLOR_SWATCHES[0]);
  const [icon, setIcon] = useState(ICON_CHOICES[0]);
  const [rules, setRules] = useState(['Be curious before being critical.', 'Bring stories, humor, and honest takes.']);
  const [bannerFile, setBannerFile] = useState(null);
  const [bannerPreview, setBannerPreview] = useState(null);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef(null);

  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);

  const handleBanner = (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    setBannerFile(f);
    setBannerPreview(URL.createObjectURL(f));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('name', name);
      fd.append('slug', slug);
      fd.append('tagline', tagline);
      fd.append('description', description);
      fd.append('category', category);
      fd.append('color', color);
      fd.append('icon', icon);
      fd.append('rules', JSON.stringify(rules.filter((r) => r.trim())));
      if (bannerFile) fd.append('banner', bannerFile);
      const data = await api('/api/communities', { method: 'POST', body: fd });
      onCreated(data.community);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel" role="dialog" aria-modal="true" aria-label="Create a community" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">Create a Community</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {error && <div className="error-banner">{error}</div>}

          {/* Live preview card */}
          <div style={{ border: '1px solid var(--border)', borderRadius: 16, overflow: 'hidden', marginBottom: 18 }}>
            <div
              style={{
                height: 76,
                background: bannerPreview
                  ? `center/cover url(${bannerPreview})`
                  : `linear-gradient(135deg, ${color}, ${color}99)`,
                position: 'relative',
              }}
            >
              <button
                type="button"
                className="btn-secondary"
                style={{ position: 'absolute', right: 10, bottom: 10, padding: '5px 10px', fontSize: '0.74rem' }}
                onClick={() => fileRef.current?.click()}
              >
                <ImagePlus size={13} /> {bannerPreview ? 'Change banner' : 'Add banner'}
              </button>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={handleBanner} />
            </div>
            <div style={{ padding: '0 14px 12px', display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 46,
                  height: 46,
                  borderRadius: 13,
                  background: color,
                  marginTop: -22,
                  border: '3px solid var(--surface)',
                  display: 'grid',
                  placeItems: 'center',
                  fontSize: '1.4rem',
                  flexShrink: 0,
                }}
              >
                {icon}
              </div>
              <div style={{ paddingTop: 4, minWidth: 0 }}>
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '1.05rem' }}>
                  {name || 'Your Community Name'}
                </div>
                <div style={{ fontSize: '0.75rem', color: 'var(--ink-faint)', fontWeight: 600 }}>
                  c/{slug || 'your-community'} · {category}
                </div>
              </div>
            </div>
          </div>

          <div className="field">
            <label className="field-label">Community Name</label>
            <input
              className="input"
              placeholder="e.g. Midnight Cinema Club"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              maxLength={48}
            />
          </div>

          <div className="field">
            <label className="field-label">Tagline</label>
            <input
              className="input"
              placeholder="One punchy line about what people share here"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              required
              maxLength={140}
            />
          </div>

          <div className="field">
            <label className="field-label">Category</label>
            <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
              {COMMUNITY_CATEGORIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label className="field-label">Accent Color</label>
            <div className="swatch-row">
              {COLOR_SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={`swatch ${color === c ? 'selected' : ''}`}
                  style={{ background: c }}
                  onClick={() => setColor(c)}
                  aria-label={`Color ${c}`}
                />
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label">Community Icon</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {ICON_CHOICES.map((em) => (
                <button
                  key={em}
                  type="button"
                  className={`emoji-btn ${icon === em ? 'selected' : ''}`}
                  onClick={() => setIcon(em)}
                >
                  {em}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label">About (optional)</label>
            <textarea
              className="textarea"
              style={{ minHeight: 74 }}
              placeholder="Tell newcomers the vibe, what belongs here, and how debates should feel."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={500}
            />
          </div>

          <div className="field">
            <label className="field-label">Community Norms</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {rules.map((rule, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="input"
                    value={rule}
                    placeholder={`Rule ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...rules];
                      next[idx] = e.target.value;
                      setRules(next);
                    }}
                  />
                  {rules.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => setRules(rules.filter((_, i) => i !== idx))}
                      aria-label="Remove rule"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
              {rules.length < 6 && (
                <button type="button" className="btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setRules([...rules, ''])}>
                  <Plus size={14} /> Add norm
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Creating…' : 'Launch Community'}
          </button>
        </div>
      </form>
    </div>
  );
}
