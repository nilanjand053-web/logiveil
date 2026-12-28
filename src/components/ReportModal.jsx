import { useState } from 'react';
import { X, Flag } from 'lucide-react';
import { api } from '../lib/constants.js';

const REASONS = [
  'Spam or scam',
  'Harassment or bullying',
  'Hate speech or abuse',
  'Explicit or unsafe content',
  'Misinformation',
  'Impersonation',
  'Other',
];

export function ReportModal({ targetType, targetId, targetLabel, onClose, onSubmitted }) {
  const [reason, setReason] = useState(REASONS[0]);
  const [details, setDetails] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await api('/api/reports', {
        method: 'POST',
        body: JSON.stringify({ targetType, targetId, reason, details }),
      });
      onSubmitted?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <form className="modal-panel narrow" role="dialog" aria-modal="true" aria-label="Report content" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Flag size={18} style={{ color: 'var(--accent)' }} /> Report {targetType}
          </h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-body">
          {error && <div className="error-banner">{error}</div>}
          {targetLabel && (
            <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', marginBottom: 14, padding: '8px 12px', borderRadius: 10, background: 'var(--bg)' }}>
              {targetLabel}
            </div>
          )}

          <div className="field">
            <label className="field-label">Why are you reporting this?</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  className={`user-pick-row ${reason === r ? 'selected' : ''}`}
                  style={{ padding: '9px 12px', justifyContent: 'space-between', fontSize: '0.86rem', fontWeight: 600 }}
                  onClick={() => setReason(r)}
                >
                  <span>{r}</span>
                  {reason === r && <span style={{ color: 'var(--accent)' }}>✓</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="field">
            <label className="field-label">Additional details (optional)</label>
            <textarea
              className="textarea"
              style={{ minHeight: 72 }}
              placeholder="Give the Logiveil moderation team any helpful context…"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              maxLength={500}
            />
          </div>
        </div>

        <div className="modal-footer">
          <button type="button" className="btn-ghost" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={submitting}>
            {submitting ? 'Submitting…' : 'Submit Report'}
          </button>
        </div>
      </form>
    </div>
  );
}
