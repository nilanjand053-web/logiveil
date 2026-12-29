import { useEffect, useRef, useState } from 'react';
import { X, Download, Share2, Copy, Sparkles } from 'lucide-react';
import { TONE_MAP } from '../lib/constants.js';

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = words[i];
      if (lines.length === maxLines - 1) {
        let last = words.slice(i).join(' ');
        while (ctx.measureText(last + '…').width > maxWidth && last.length > 4) {
          last = last.slice(0, -1);
        }
        lines.push(i < words.length - 1 && ctx.measureText(words.slice(i).join(' ')).width > maxWidth ? `${last.trim()}…` : last);
        return lines;
      }
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function ShareCardModal({ post, currentUser, onClose, showToast }) {
  const canvasRef = useRef(null);
  const [dataUrl, setDataUrl] = useState('');
  const [rendering, setRendering] = useState(true);

  const shareLink = `${window.location.origin}/?post=${post.id}${currentUser?.referralCode ? `&ref=${currentUser.referralCode}` : ''}`;

  useEffect(() => {
    let active = true;
    const render = async () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const W = 1080;
      const H = 1080;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');

      // Deep obsidian backdrop
      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#070614');
      bg.addColorStop(0.5, '#110E2A');
      bg.addColorStop(1, '#091230');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      // Purple / Blue / Orange ambient glows
      const glow1 = ctx.createRadialGradient(180, 140, 20, 180, 140, 520);
      glow1.addColorStop(0, 'rgba(124, 58, 237, 0.42)');
      glow1.addColorStop(1, 'rgba(124, 58, 237, 0)');
      ctx.fillStyle = glow1;
      ctx.fillRect(0, 0, W, H);

      const glow2 = ctx.createRadialGradient(900, 180, 20, 900, 180, 500);
      glow2.addColorStop(0, 'rgba(37, 99, 235, 0.36)');
      glow2.addColorStop(1, 'rgba(37, 99, 235, 0)');
      ctx.fillStyle = glow2;
      ctx.fillRect(0, 0, W, H);

      const glow3 = ctx.createRadialGradient(540, 980, 20, 540, 980, 480);
      glow3.addColorStop(0, 'rgba(255, 122, 26, 0.28)');
      glow3.addColorStop(1, 'rgba(255, 122, 26, 0)');
      ctx.fillStyle = glow3;
      ctx.fillRect(0, 0, W, H);

      // Elevated inner glass card
      drawRoundedRect(ctx, 64, 72, W - 128, H - 144, 44);
      ctx.fillStyle = 'rgba(19, 19, 34, 0.9)';
      ctx.fill();
      const borderGrad = ctx.createLinearGradient(64, 72, W - 64, H - 72);
      borderGrad.addColorStop(0, '#7C3AED');
      borderGrad.addColorStop(0.5, '#3B82F6');
      borderGrad.addColorStop(1, '#FF7A1A');
      ctx.lineWidth = 4;
      ctx.strokeStyle = borderGrad;
      ctx.stroke();

      // Load original Phoenix logo
      try {
        const logo = new Image();
        logo.crossOrigin = 'anonymous';
        await new Promise((resolve) => {
          logo.onload = resolve;
          logo.onerror = resolve;
          logo.src = '/icon.svg?v=2';
        });
        if (logo.complete && logo.naturalWidth > 0) {
          ctx.drawImage(logo, 118, 124, 68, 68);
        }
      } catch {}

      // Brand header
      ctx.fillStyle = '#F5F4FB';
      ctx.font = '700 40px Georgia, serif';
      ctx.fillText('Logiveil', 202, 162);
      ctx.fillStyle = '#9C96BE';
      ctx.font = '600 17px system-ui, sans-serif';
      ctx.fillText('THOUGHTS · STORIES · VOICES', 203, 187);

      // Tone badge
      const tone = TONE_MAP[post.tone] || TONE_MAP.thought;
      const badgeText = `${tone.emoji} ${tone.label.toUpperCase()}`;
      ctx.font = '700 20px system-ui, sans-serif';
      const bw = ctx.measureText(badgeText).width + 44;
      drawRoundedRect(ctx, W - 118 - bw, 134, bw, 46, 23);
      ctx.fillStyle = 'rgba(124, 58, 237, 0.25)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(147, 83, 255, 0.7)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#E0E7FF';
      ctx.fillText(badgeText, W - 118 - bw + 22, 164);

      // Author line
      let y = 278;
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 32px system-ui, sans-serif';
      ctx.fillText(post.author.displayName, 118, y);
      const nameW = ctx.measureText(post.author.displayName).width;
      ctx.fillStyle = '#9CA3AF';
      ctx.font = '500 26px system-ui, sans-serif';
      ctx.fillText(`@${post.author.username}`, 132 + nameW, y);
      y += 42;
      if (post.community) {
        ctx.fillStyle = '#60A5FA';
        ctx.font = '600 22px system-ui, sans-serif';
        ctx.fillText(`${post.community.icon} c/${post.community.slug}`, 118, y);
        y += 38;
      }

      y += 28;

      // Headline
      if (post.title) {
        ctx.fillStyle = '#FFFFFF';
        ctx.font = '700 54px Georgia, serif';
        const titleLines = wrapLines(ctx, post.title, W - 236, 3);
        for (const ln of titleLines) {
          ctx.fillText(ln, 118, y);
          y += 66;
        }
        y += 18;
      }

      // Body excerpt
      if (post.body) {
        ctx.fillStyle = '#D5D2E8';
        ctx.font = '400 34px system-ui, sans-serif';
        const bodyLines = wrapLines(ctx, post.body, W - 236, post.title ? 7 : 10);
        for (const ln of bodyLines) {
          ctx.fillText(ln, 118, y);
          y += 48;
        }
      }

      // Footer divider
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(118, H - 188);
      ctx.lineTo(W - 118, H - 188);
      ctx.stroke();

      // Engagement summary
      const rxTotal = Object.values(post.reactions || {}).reduce((a, b) => a + Number(b || 0), 0);
      ctx.fillStyle = '#FF9342';
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.fillText(`❤️ ${rxTotal} reactions   ·   💬 ${post.commentCount} ${post.commentCount === 1 ? 'reply' : 'replies'}`, 118, H - 134);

      // Call to action
      ctx.fillStyle = '#B6B3CC';
      ctx.font = '600 22px system-ui, sans-serif';
      const domain = window.location.host || 'logiveil.onrender.com';
      const cta = `Join the conversation on ${domain}`;
      const cw = ctx.measureText(cta).width;
      ctx.fillText(cta, W - 118 - cw, H - 134);

      if (active) {
        setDataUrl(canvas.toDataURL('image/png'));
        setRendering(false);
      }
    };
    render();
    return () => { active = false; };
  }, [post]);

  const handleDownload = () => {
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `logiveil-${post.id}.png`;
    a.click();
    showToast?.('Image card downloaded — ready for Stories & Status!');
  };

  const handleNativeShare = async () => {
    try {
      if (navigator.canShare && dataUrl) {
        const res = await fetch(dataUrl);
        const blob = await res.blob();
        const file = new File([blob], `logiveil-${post.id}.png`, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: post.title || 'Post on Logiveil',
            text: `Check out this conversation on Logiveil! ${shareLink}`,
            files: [file],
          });
          return;
        }
      }
      if (navigator.share) {
        await navigator.share({
          title: post.title || 'Post on Logiveil',
          text: post.body?.slice(0, 140),
          url: shareLink,
        });
        return;
      }
      handleDownload();
    } catch {}
  };

  const copyLink = () => {
    navigator.clipboard?.writeText(shareLink).catch(() => {});
    showToast?.('Share link copied (with your invite code!)');
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" role="dialog" aria-modal="true" aria-label="Share as Image Card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Sparkles size={18} style={{ color: 'var(--accent)' }} /> Share as Image Card
          </h2>
          <button type="button" className="icon-btn" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
          <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-muted)', textAlign: 'center' }}>
            Perfect for <strong>Instagram Stories</strong>, <strong>WhatsApp Status</strong>, and group chats.
          </p>
          <canvas ref={canvasRef} style={{ display: 'none' }} />
          {dataUrl ? (
            <img
              src={dataUrl}
              alt="Logiveil share card"
              style={{ width: '100%', maxWidth: 380, borderRadius: 18, border: '1px solid var(--border-strong)', boxShadow: 'var(--shadow-lg)' }}
            />
          ) : (
            <div style={{ padding: 60, color: 'var(--ink-faint)' }}>{rendering ? 'Generating card…' : 'Could not render preview.'}</div>
          )}
        </div>

        <div className="modal-footer" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <button type="button" className="btn-secondary" onClick={copyLink}>
            <Copy size={15} /> Copy Link
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={handleDownload} disabled={!dataUrl}>
              <Download size={15} /> Download PNG
            </button>
            <button type="button" className="btn-primary" onClick={handleNativeShare} disabled={!dataUrl}>
              <Share2 size={15} /> Share
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
