import { useState } from 'react';
import { MessageCircle, Bookmark, Share2, Trash2, Eye, BarChart3, Repeat2, Pencil, Flag, Crown, Shield, Image as ImageIcon } from 'lucide-react';
import { Avatar } from './Avatar.jsx';
import { WaveformPlayer } from './WaveformPlayer.jsx';
import { RichText } from './RichText.jsx';
import { TONE_MAP, REACTIONS, formatRelativeTime } from '../lib/constants.js';

export function PostCard({
  post,
  currentUser,
  onOpenPost,
  onOpenCommunity,
  onOpenProfile,
  onHashtagClick,
  onReact,
  onBookmark,
  onVote,
  onEdit,
  onDelete,
  onQuote,
  onReport,
  onShare,
  onShareCard,
  onOpenLightbox,
  compact = false,
}) {
  const [expanded, setExpanded] = useState(compact);
  const [spoilerRevealed, setSpoilerRevealed] = useState(!post.spoilerNote);

  const tone = TONE_MAP[post.tone] || TONE_MAP.thought;
  const images = (post.media || []).filter((m) => m.kind === 'image');
  const videos = (post.media || []).filter((m) => m.kind === 'video');
  const audios = (post.media || []).filter((m) => m.kind === 'audio');
  const isOwner = currentUser && currentUser.id === post.author.id;
  const canDelete = isOwner || (currentUser && (currentUser.role === 'owner' || currentUser.role === 'moderator'));
  const isLong = !compact && post.body && post.body.length > 360;
  const displayedBody = isLong && !expanded ? `${post.body.slice(0, 360).trimEnd()}…` : post.body;

  return (
    <article className="post-card">
      <div className="post-header">
        <div className="post-author-row">
          <button type="button" onClick={() => onOpenProfile?.(post.author.username)}>
            <Avatar user={post.author} size={40} />
          </button>
          <div className="post-author-meta">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="post-author-name"
                onClick={() => onOpenProfile?.(post.author.username)}
                style={{ textAlign: 'left' }}
              >
                {post.author.displayName}
              </button>
              {post.author.role === 'owner' && <span className="role-badge owner"><Crown size={10} /> Owner</span>}
              {post.author.role === 'moderator' && <span className="role-badge mod"><Shield size={10} /> Mod</span>}
              <button
                type="button"
                style={{ fontSize: '0.78rem', color: 'var(--ink-faint)' }}
                onClick={() => onOpenProfile?.(post.author.username)}
              >
                @{post.author.username}
              </button>
            </div>
            <div className="post-subline">
              {post.community && (
                <>
                  <button
                    type="button"
                    className="comm-chip"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenCommunity?.(post.community.slug);
                    }}
                  >
                    <span>{post.community.icon}</span> c/{post.community.slug}
                  </button>
                  <span>·</span>
                </>
              )}
              <span>{formatRelativeTime(post.createdAt)}</span>
              {post.editedAt && <span style={{ fontStyle: 'italic' }}>· edited</span>}
            </div>
          </div>
        </div>

        <span className="tone-badge" style={{ color: tone.color, background: tone.bg }}>
          <span>{tone.emoji}</span> {tone.label}
        </span>
      </div>

      {post.title && (
        <h3 className="post-title" onClick={() => onOpenPost?.(post)}>
          <RichText text={post.title} onHashtagClick={onHashtagClick} onMentionClick={onOpenProfile} />
        </h3>
      )}

      {!spoilerRevealed ? (
        <div className="spoiler-banner">
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>Content / Spoiler note</div>
            <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>{post.spoilerNote}</div>
          </div>
          <button type="button" className="btn-secondary" onClick={() => setSpoilerRevealed(true)}>
            <Eye size={15} /> Reveal
          </button>
        </div>
      ) : (
        <>
          {displayedBody && (
            <p className="post-body" onClick={() => !compact && onOpenPost?.(post)} style={{ cursor: !compact ? 'pointer' : 'text' }}>
              <RichText text={displayedBody} onHashtagClick={onHashtagClick} onMentionClick={onOpenProfile} />
            </p>
          )}
          {isLong && (
            <button type="button" className="read-more-btn" onClick={() => setExpanded((v) => !v)}>
              {expanded ? 'Show less' : 'Read full story'}
            </button>
          )}

          {images.length > 0 && (
            <div className={`media-grid count-${Math.min(4, images.length)}`}>
              {images.slice(0, 4).map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className="media-img-wrap"
                  onClick={() => onOpenLightbox?.(img.url)}
                  aria-label="View full image"
                >
                  <img src={img.url} alt={post.title || 'Post attachment'} loading="lazy" />
                </button>
              ))}
            </div>
          )}

          {videos.map((vid) => (
            <div key={vid.id} className="post-video-wrap" onClick={(e) => e.stopPropagation()}>
              <video src={vid.url} className="post-video" controls playsInline preload="metadata" />
            </div>
          ))}

          {audios.map((aud) => (
            <WaveformPlayer
              key={aud.id}
              id={aud.id}
              url={aud.url}
              title={post.title || `${post.author.displayName}'s voice note`}
              subtitle={post.community ? `c/${post.community.slug} · ${post.author.displayName}` : `@${post.author.username}`}
              durationSec={aud.durationSec}
              waveform={aud.waveform}
            />
          ))}

          {post.quotePost && (
            <div
              className="quote-card"
              onClick={(e) => {
                e.stopPropagation();
                onOpenPost?.(post.quotePost);
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                <Avatar user={post.quotePost.author} size={20} />
                <strong style={{ fontSize: '0.8rem' }}>{post.quotePost.author.displayName}</strong>
                <span style={{ fontSize: '0.74rem', color: 'var(--ink-faint)' }}>@{post.quotePost.author.username}</span>
              </div>
              {post.quotePost.title && (
                <div style={{ fontFamily: 'var(--font-display)', fontWeight: 600, fontSize: '0.94rem', marginBottom: 2 }}>
                  {post.quotePost.title}
                </div>
              )}
              <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                {post.quotePost.body}
              </div>
            </div>
          )}

          {post.poll && (
            <div className="poll-box">
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.76rem', fontWeight: 700, color: 'var(--ink-faint)' }}>
                <BarChart3 size={14} /> Poll
              </div>
              {post.poll.options.map((opt) => {
                const total = post.poll.totalVotes || 0;
                const pct = total > 0 ? Math.round((opt.votes / total) * 100) : 0;
                const selected = post.poll.userVoteOptionId === opt.id;
                const showResults = Boolean(post.poll.userVoteOptionId) || total > 0;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    className={`poll-option ${selected ? 'selected' : ''}`}
                    onClick={() => onVote(post.id, opt.id)}
                  >
                    {showResults && <span className="poll-fill" style={{ width: `${pct}%` }} />}
                    <span className="poll-label">
                      {selected ? '✓ ' : ''}
                      {opt.label}
                    </span>
                    {showResults && <span className="poll-pct">{pct}%</span>}
                  </button>
                );
              })}
              <div className="poll-footer">{post.poll.totalVotes} {post.poll.totalVotes === 1 ? 'vote' : 'votes'} · Tap to weigh in</div>
            </div>
          )}
        </>
      )}

      <div className="post-actions">
        <div className="reaction-strip">
          {REACTIONS.map((rx) => {
            const count = post.reactions?.[rx.id] || 0;
            const active = (post.userReactions || []).includes(rx.id);
            return (
              <button
                key={rx.id}
                type="button"
                className={`rx-btn ${active ? 'active' : ''}`}
                title={rx.label}
                aria-label={`${rx.label} (${count})`}
                onClick={() => onReact(post.id, rx.id)}
              >
                <span>{rx.emoji}</span>
                {count > 0 && <span>{count}</span>}
              </button>
            );
          })}
        </div>

        <div className="util-actions">
          <button type="button" className="btn-ghost" onClick={() => onOpenPost?.(post)} aria-label="Open discussion">
            <MessageCircle size={16} />
            <span>{post.commentCount}</span>
          </button>
          {onQuote && (
            <button type="button" className="icon-btn" title="Quote repost" onClick={() => onQuote(post)}>
              <Repeat2 size={16} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label={post.bookmarked ? 'Remove bookmark' : 'Bookmark post'}
            title={post.bookmarked ? 'Saved' : 'Save'}
            onClick={() => onBookmark(post.id)}
            style={post.bookmarked ? { color: 'var(--accent)' } : undefined}
          >
            <Bookmark size={16} fill={post.bookmarked ? 'currentColor' : 'none'} />
          </button>
          <button type="button" className="icon-btn" aria-label="Share link" title="Copy link" onClick={() => onShare(post)}>
            <Share2 size={16} />
          </button>
          {onShareCard && (
            <button type="button" className="icon-btn" aria-label="Share as image card" title="Share as Story/Status image" onClick={() => onShareCard(post)}>
              <ImageIcon size={16} />
            </button>
          )}
          {isOwner && onEdit && (
            <button type="button" className="icon-btn" title="Edit post" onClick={() => onEdit(post)}>
              <Pencil size={15} />
            </button>
          )}
          {!isOwner && onReport && (
            <button type="button" className="icon-btn" title="Report post" onClick={() => onReport(post)}>
              <Flag size={15} />
            </button>
          )}
          {canDelete && onDelete && (
            <button type="button" className="icon-btn" aria-label="Delete post" title="Delete" onClick={() => onDelete(post.id)}>
              <Trash2 size={16} />
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
