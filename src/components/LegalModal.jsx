import { useState } from 'react';
import { X, ShieldCheck } from 'lucide-react';

export function LegalModal({ initialTab = 'privacy', onClose }) {
  const [tab, setTab] = useState(initialTab);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Logiveil Policies" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={18} style={{ color: 'var(--purple)' }} /> Logiveil Policies &amp; Safety
          </h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-body">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16 }}>
            <button type="button" className={`feed-tab ${tab === 'privacy' ? 'active' : ''}`} onClick={() => setTab('privacy')}>
              Privacy Policy
            </button>
            <button type="button" className={`feed-tab ${tab === 'terms' ? 'active' : ''}`} onClick={() => setTab('terms')}>
              Terms of Service
            </button>
            <button type="button" className={`feed-tab ${tab === 'safety' ? 'active' : ''}`} onClick={() => setTab('safety')}>
              Community Guidelines
            </button>
          </div>

          {tab === 'privacy' && (
            <div className="legal-copy">
              <h3>Privacy Policy</h3>
              <p><strong>Effective date:</strong> December 2026</p>
              <p>Logiveil respects your privacy. This policy explains what data we store when you use the Logiveil website or Android app.</p>
              <h4>1. Information You Provide</h4>
              <p>Account info (username, display name, optional email, bio, password stored using salted <code>scrypt</code> hashing), posts, comments, images, audio recordings, community memberships, groups, and direct messages you choose to send.</p>
              <h4>2. Microphone &amp; Photo Access</h4>
              <p>Microphone and photo library permissions are requested only when you explicitly record a voice note or attach an image. Audio and image files are stored solely to display your content inside Logiveil.</p>
              <h4>3. Account &amp; Data Deletion</h4>
              <p>You can permanently delete your account and associated profile, sessions, follows, posts, and messages at any time from <strong>Profile → Edit Profile → Security → Delete Account</strong>.</p>
              <h4>4. Contact</h4>
              <p>Replace this placeholder contact email before publishing to Google Play Store (e.g. <code>support@logiveil.com</code>).</p>
            </div>
          )}

          {tab === 'terms' && (
            <div className="legal-copy">
              <h3>Terms of Service</h3>
              <p>By creating an account or using Logiveil, you agree to keep conversations lawful, respectful, and safe.</p>
              <h4>1. Your Content</h4>
              <p>You retain ownership of the thoughts, stories, photos, and voice notes you post. You grant Logiveil permission to host and display that content to other users as configured (public feed, community, group, or direct message).</p>
              <h4>2. Prohibited Conduct</h4>
              <p>No spam, harassment, hate speech, threats, impersonation, unlawful material, or non-consensual sharing of private media. Logiveil owners and moderators may remove content or suspend accounts that violate these terms.</p>
              <h4>3. Moderation &amp; Appeals</h4>
              <p>Users can report posts or accounts and block abusive users directly in the app. Reports are reviewed by the Logiveil Owner &amp; Moderation Team.</p>
            </div>
          )}

          {tab === 'safety' && (
            <div className="legal-copy">
              <h3>Community Guidelines</h3>
              <p>Logiveil is built for critical, funny, honest, and memorable conversations—not abuse.</p>
              <ul>
                <li><strong>Attack ideas, not people:</strong> Sharp critical debates are welcome; personal harassment is not.</li>
                <li><strong>Use content notes:</strong> Tag heavy topics or spoilers so readers can choose when to engage.</li>
                <li><strong>Protect privacy:</strong> Never share someone else's private info, photos, or recordings without consent.</li>
                <li><strong>Report &amp; block:</strong> Use the report button on any post/profile or block users to curate your space.</li>
              </ul>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
