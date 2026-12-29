import { useState } from 'react';
import { X } from 'lucide-react';
import { api, COLOR_SWATCHES } from '../lib/constants.js';

export function AuthModal({ initialMode = 'register', onClose, onSuccess }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bio, setBio] = useState('');
  const [avatarColor, setAvatarColor] = useState(COLOR_SWATCHES[0]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const referralCode = typeof window !== 'undefined' ? localStorage.getItem('logiveil-ref') || '' : '';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        mode === 'login'
          ? { username, password }
          : { username, displayName, email, password, bio, avatarColor, referralCode };
      const data = await api(endpoint, { method: 'POST', body: JSON.stringify(payload) });
      if (mode === 'register' && referralCode) localStorage.removeItem('logiveil-ref');
      onSuccess(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel narrow" role="dialog" aria-modal="true" aria-label={mode === 'login' ? 'Sign in to Logiveil' : 'Create account'} onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">{mode === 'login' ? 'Welcome back to Logiveil' : 'Create your Logiveil account'}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
            <button
              type="button"
              className={`feed-tab ${mode === 'register' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => { setMode('register'); setError(''); }}
            >
              Create Account
            </button>
            <button
              type="button"
              className={`feed-tab ${mode === 'login' ? 'active' : ''}`}
              style={{ flex: 1 }}
              onClick={() => { setMode('login'); setError(''); }}
            >
              Sign In
            </button>
          </div>

          {error && <div className="error-banner">{error}</div>}
          {mode === 'register' && referralCode && (
            <div style={{ padding: '8px 12px', borderRadius: 10, background: 'var(--purple-soft)', border: '1px solid var(--purple)', fontSize: '0.8rem', fontWeight: 600, marginBottom: 12 }}>
              🎉 Invite code <strong>{referralCode}</strong> applied!
            </div>
          )}

          <div className="field">
            <label className="field-label">{mode === 'login' ? 'Username or Email' : 'Username'}</label>
            <input
              className="input"
              placeholder={mode === 'login' ? '@username or email' : 'e.g. alex_writes'}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>

          {mode === 'register' && (
            <>
              <div className="field">
                <label className="field-label">Display Name</label>
                <input
                  className="input"
                  placeholder="How people see you"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label className="field-label">Email (optional)</label>
                <input
                  className="input"
                  type="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </>
          )}

          <div className="field">
            <label className="field-label">Password</label>
            <input
              className="input"
              type="password"
              placeholder={mode === 'register' ? 'At least 6 characters' : 'Your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>

          {mode === 'register' && (
            <>
              <div className="field">
                <label className="field-label">Short bio (optional)</label>
                <input
                  className="input"
                  placeholder="What do you love talking about?"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                />
              </div>
              <div className="field">
                <label className="field-label">Avatar Color</label>
                <div className="swatch-row">
                  {COLOR_SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      className={`swatch ${avatarColor === c ? 'selected' : ''}`}
                      style={{ background: c }}
                      onClick={() => setAvatarColor(c)}
                      aria-label={`Choose color ${c}`}
                    />
                  ))}
                </div>
              </div>
            </>
          )}

          <button type="submit" className="btn-primary" style={{ width: '100%', marginTop: 6 }} disabled={loading}>
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Join Logiveil'}
          </button>
        </form>
      </div>
    </div>
  );
}
