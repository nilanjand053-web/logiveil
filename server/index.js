import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db,
  initSchema,
  hashPassword,
  verifyPassword,
  generateId,
  generateInviteCode,
  extractHashtags,
  extractMentions,
  createNotification,
  UPLOADS_DIR,
  SEED_MEDIA_DIR,
} from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');

initSchema();

const app = express();
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3456);
const SESSION_COOKIE = 'logiveil_session';

app.use(express.json({ limit: '5mb' }));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, name: 'Logiveil', time: Date.now() });
});

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function getCurrentUser(req) {
  const cookies = parseCookies(req);
  const auth = req.headers.authorization || '';
  const token = cookies[SESSION_COOKIE] || (auth.startsWith('Bearer ') ? auth.slice(7).trim() : '');
  if (!token) return null;
  return (
    db
      .prepare(
        `SELECT u.id, u.username, u.display_name, u.email, u.bio, u.location, u.website, u.avatar_color, u.avatar_url, u.banner_url, u.role, u.is_banned, u.created_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token = ? AND s.expires_at > ? AND u.is_banned = 0`
      )
      .get(token, Date.now()) || null
  );
}

function createSession(res, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const expires = now + 30 * 24 * 60 * 60 * 1000;
  db.prepare(`INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`).run(
    token,
    userId,
    now,
    expires
  );
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${30 * 24 * 60 * 60}`
  );
  return token;
}

function requireAuth(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.user = user;
  next();
}

function requireStaff(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (user.role !== 'owner' && user.role !== 'moderator') {
    return res.status(403).json({ error: 'Owner or moderator access required.' });
  }
  req.user = user;
  next();
}

function requireOwner(req, res, next) {
  const user = getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner access required.' });
  }
  req.user = user;
  next();
}

function sanitizeUser(u, extra = {}) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    displayName: u.display_name,
    bio: u.bio || '',
    location: u.location || '',
    website: u.website || '',
    avatarColor: u.avatar_color || '#7C3AED',
    avatarUrl: u.avatar_url || null,
    bannerUrl: u.banner_url || null,
    role: u.role || 'user',
    isBanned: Boolean(u.is_banned),
    createdAt: u.created_at,
    ...extra,
  };
}

function slugify(str) {
  return String(str || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 40);
}

function hydrateUsers(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const followers = db.prepare(`SELECT following_id as uid, COUNT(*) as cnt FROM follows WHERE following_id IN (${ph}) GROUP BY following_id`).all(...ids);
  const following = db.prepare(`SELECT follower_id as uid, COUNT(*) as cnt FROM follows WHERE follower_id IN (${ph}) GROUP BY follower_id`).all(...ids);
  const posts = db.prepare(`SELECT author_id as uid, COUNT(*) as cnt FROM posts WHERE author_id IN (${ph}) GROUP BY author_id`).all(...ids);
  const viewerFollows = viewerId
    ? db.prepare(`SELECT following_id FROM follows WHERE follower_id = ? AND following_id IN (${ph})`).all(viewerId, ...ids)
    : [];
  const viewerBlocks = viewerId
    ? db.prepare(`SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocked_id IN (${ph})`).all(viewerId, ...ids)
    : [];

  const flMap = new Map(followers.map((x) => [x.uid, x.cnt]));
  const fgMap = new Map(following.map((x) => [x.uid, x.cnt]));
  const pMap = new Map(posts.map((x) => [x.uid, x.cnt]));
  const vfSet = new Set(viewerFollows.map((x) => x.following_id));
  const vbSet = new Set(viewerBlocks.map((x) => x.blocked_id));

  return rows.map((u) =>
    sanitizeUser(u, {
      followerCount: flMap.get(u.id) || 0,
      followingCount: fgMap.get(u.id) || 0,
      postCount: pMap.get(u.id) || 0,
      isFollowing: vfSet.has(u.id),
      isBlocked: vbSet.has(u.id),
    })
  );
}

app.use('/media/seed', express.static(SEED_MEDIA_DIR, { maxAge: '1h' }));
app.use('/media/uploads', express.static(UPLOADS_DIR, { maxAge: '1h' }));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase() || (file.mimetype.startsWith('audio/') ? '.webm' : '.png');
    const safeExt = /^[a-z0-9.]{1,8}$/i.test(ext) ? ext : '.bin';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith('image/') && !file.mimetype.startsWith('audio/')) {
      return cb(new Error('Only image and audio files are supported.'));
    }
    cb(null, true);
  },
});

function parseWaveform(raw, fallbackLen = 40) {
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 4) {
        return JSON.stringify(parsed.slice(0, 64).map((v) => Math.max(0.12, Math.min(1, Number(v) || 0.35))));
      }
    } catch {}
  }
  return JSON.stringify(
    Array.from({ length: fallbackLen }, (_, i) => Number((0.24 + 0.62 * Math.abs(Math.sin(i * 0.46))).toFixed(2)))
  );
}

const BASE_POST_SELECT = `
  SELECT p.*,
    u.username as author_username, u.display_name as author_display_name, u.avatar_color as author_avatar_color, u.avatar_url as author_avatar_url, u.role as author_role,
    c.slug as community_slug, c.name as community_name, c.color as community_color, c.icon as community_icon
  FROM posts p
  JOIN users u ON u.id = p.author_id
  LEFT JOIN communities c ON c.id = p.community_id
`;

function hydratePosts(rows, viewerId, includeQuotes = true) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const mediaRows = db.prepare(`SELECT * FROM post_media WHERE post_id IN (${ph}) ORDER BY sort_order ASC`).all(...ids);
  const rxRows = db.prepare(`SELECT post_id, reaction, COUNT(*) as cnt FROM post_reactions WHERE post_id IN (${ph}) GROUP BY post_id, reaction`).all(...ids);
  const viewerRxRows = viewerId ? db.prepare(`SELECT post_id, reaction FROM post_reactions WHERE post_id IN (${ph}) AND user_id = ?`).all(...ids, viewerId) : [];
  const commentCounts = db.prepare(`SELECT post_id, COUNT(*) as cnt FROM comments WHERE post_id IN (${ph}) GROUP BY post_id`).all(...ids);
  const bookmarkRows = viewerId ? db.prepare(`SELECT post_id FROM bookmarks WHERE post_id IN (${ph}) AND user_id = ?`).all(...ids, viewerId) : [];
  const pollOpts = db.prepare(`SELECT * FROM poll_options WHERE post_id IN (${ph}) ORDER BY sort_order ASC`).all(...ids);
  const pollVotes = db.prepare(`SELECT post_id, option_id, COUNT(*) as cnt FROM poll_votes WHERE post_id IN (${ph}) GROUP BY post_id, option_id`).all(...ids);
  const viewerPollVotes = viewerId ? db.prepare(`SELECT post_id, option_id FROM poll_votes WHERE post_id IN (${ph}) AND user_id = ?`).all(...ids, viewerId) : [];

  const quoteIds = includeQuotes ? [...new Set(rows.map((r) => r.quote_post_id).filter(Boolean))] : [];
  const quoteMap = new Map();
  if (quoteIds.length) {
    const qph = quoteIds.map(() => '?').join(',');
    const qRows = db.prepare(`${BASE_POST_SELECT} WHERE p.id IN (${qph})`).all(...quoteIds);
    for (const qp of hydratePosts(qRows, viewerId, false)) {
      quoteMap.set(qp.id, qp);
    }
  }

  const mediaMap = new Map();
  for (const m of mediaRows) {
    if (!mediaMap.has(m.post_id)) mediaMap.set(m.post_id, []);
    let waveform = [];
    try { waveform = JSON.parse(m.waveform_json || '[]'); } catch {}
    mediaMap.get(m.post_id).push({
      id: m.id, kind: m.kind, url: m.url, filename: m.filename, mimeType: m.mime_type, durationSec: m.duration_sec || 0, waveform,
    });
  }

  const rxMap = new Map();
  for (const r of rxRows) {
    if (!rxMap.has(r.post_id)) rxMap.set(r.post_id, {});
    rxMap.get(r.post_id)[r.reaction] = r.cnt;
  }
  const viewerRxMap = new Map();
  for (const r of viewerRxRows) {
    if (!viewerRxMap.has(r.post_id)) viewerRxMap.set(r.post_id, []);
    viewerRxMap.get(r.post_id).push(r.reaction);
  }
  const cmCountMap = new Map(commentCounts.map((c) => [c.post_id, c.cnt]));
  const bmSet = new Set(bookmarkRows.map((b) => b.post_id));

  const pollMap = new Map();
  const voteCountMap = new Map(pollVotes.map((v) => [`${v.post_id}:${v.option_id}`, v.cnt]));
  const viewerVoteMap = new Map(viewerPollVotes.map((v) => [v.post_id, v.option_id]));
  for (const opt of pollOpts) {
    if (!pollMap.has(opt.post_id)) pollMap.set(opt.post_id, []);
    pollMap.get(opt.post_id).push({
      id: opt.id, label: opt.label, votes: voteCountMap.get(`${opt.post_id}:${opt.id}`) || 0,
    });
  }

  return rows.map((r) => {
    const opts = pollMap.get(r.id) || [];
    const totalVotes = opts.reduce((s, o) => s + o.votes, 0);
    return {
      id: r.id,
      tone: r.tone,
      title: r.title || '',
      body: r.body,
      spoilerNote: r.spoiler_note || '',
      editedAt: r.edited_at || null,
      createdAt: r.created_at,
      author: {
        id: r.author_id,
        username: r.author_username,
        displayName: r.author_display_name,
        avatarColor: r.author_avatar_color,
        avatarUrl: r.author_avatar_url || null,
        role: r.author_role || 'user',
      },
      community: r.community_id
        ? {
            id: r.community_id,
            slug: r.community_slug,
            name: r.community_name,
            color: r.community_color,
            icon: r.community_icon,
          }
        : null,
      media: mediaMap.get(r.id) || [],
      reactions: rxMap.get(r.id) || {},
      userReactions: viewerRxMap.get(r.id) || [],
      commentCount: cmCountMap.get(r.id) || 0,
      bookmarked: bmSet.has(r.id),
      quotePost: r.quote_post_id ? quoteMap.get(r.quote_post_id) || null : null,
      poll: opts.length
        ? { options: opts, totalVotes, userVoteOptionId: viewerVoteMap.get(r.id) || null }
        : null,
    };
  });
}

function hydrateCommunities(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const memberCounts = db.prepare(`SELECT community_id, COUNT(*) as cnt FROM community_members WHERE community_id IN (${ph}) GROUP BY community_id`).all(...ids);
  const postCounts = db.prepare(`SELECT community_id, COUNT(*) as cnt FROM posts WHERE community_id IN (${ph}) GROUP BY community_id`).all(...ids);
  const joinedRows = viewerId ? db.prepare(`SELECT community_id FROM community_members WHERE community_id IN (${ph}) AND user_id = ?`).all(...ids, viewerId) : [];

  const mMap = new Map(memberCounts.map((m) => [m.community_id, m.cnt]));
  const pMap = new Map(postCounts.map((p) => [p.community_id, p.cnt]));
  const jSet = new Set(joinedRows.map((j) => j.community_id));

  return rows.map((c) => {
    let rules = [];
    try { rules = JSON.parse(c.rules_json || '[]'); } catch {}
    return {
      id: c.id,
      slug: c.slug,
      name: c.name,
      tagline: c.tagline,
      description: c.description || '',
      category: c.category,
      color: c.color,
      icon: c.icon,
      bannerUrl: c.banner_url || null,
      rules,
      creatorId: c.creator_id,
      createdAt: c.created_at,
      memberCount: mMap.get(c.id) || 0,
      postCount: pMap.get(c.id) || 0,
      joined: jSet.has(c.id),
    };
  });
}

function hydrateConversations(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const members = db
    .prepare(
      `SELECT cm.conversation_id, cm.role, cm.last_read_at, u.id, u.username, u.display_name, u.avatar_color, u.avatar_url, u.bio, u.created_at
       FROM conversation_members cm
       JOIN users u ON u.id = cm.user_id
       WHERE cm.conversation_id IN (${ph})`
    )
    .all(...ids);

  const memberMap = new Map();
  for (const m of members) {
    if (!memberMap.has(m.conversation_id)) memberMap.set(m.conversation_id, []);
    memberMap.get(m.conversation_id).push({
      id: m.id,
      username: m.username,
      displayName: m.display_name,
      avatarColor: m.avatar_color,
      avatarUrl: m.avatar_url || null,
      role: m.role,
      lastReadAt: m.last_read_at || 0,
    });
  }

  return rows.map((c) => {
    const mList = memberMap.get(c.id) || [];
    const viewerMember = mList.find((m) => m.id === viewerId);
    const other = c.kind === 'dm' ? mList.find((m) => m.id !== viewerId) || mList[0] || null : null;
    const lastMsg = db
      .prepare(
        `SELECT m.*, u.display_name as sender_name, u.username as sender_username
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.conversation_id = ?
         ORDER BY m.created_at DESC LIMIT 1`
      )
      .get(c.id);
    const unreadCount = viewerMember
      ? db
          .prepare(
            `SELECT COUNT(*) as cnt FROM messages
             WHERE conversation_id = ? AND sender_id != ? AND created_at > ?`
          )
          .get(c.id, viewerId, viewerMember.lastReadAt || 0).cnt
      : 0;

    return {
      id: c.id,
      kind: c.kind,
      name: c.kind === 'dm' ? other?.displayName || 'Direct Message' : c.name,
      description: c.description || '',
      icon: c.icon || '👥',
      color: c.color || '#7C3AED',
      avatarUrl: c.kind === 'dm' ? other?.avatarUrl || null : c.avatar_url || null,
      isPublic: Boolean(c.is_public),
      inviteCode: viewerMember ? c.invite_code : null,
      ownerId: c.owner_id,
      createdAt: c.created_at,
      members: mList,
      memberCount: mList.length,
      joined: Boolean(viewerMember),
      otherUser: other,
      unreadCount,
      lastMessage: lastMsg
        ? {
            id: lastMsg.id,
            body: lastMsg.body,
            hasImage: Boolean(lastMsg.image_url),
            hasAudio: Boolean(lastMsg.audio_url),
            senderId: lastMsg.sender_id,
            senderName: lastMsg.sender_name,
            createdAt: lastMsg.created_at,
          }
        : null,
    };
  });
}

function handleMentions(text, actor, entityType, entityId, label) {
  const handles = extractMentions(text);
  for (const h of handles) {
    const target = db.prepare(`SELECT id FROM users WHERE lower(username) = lower(?)`).get(h);
    if (target && target.id !== actor.id) {
      createNotification({
        userId: target.id,
        actorId: actor.id,
        type: 'mention',
        entityType,
        entityId,
        message: `${actor.display_name} mentioned you in ${label}`,
      });
    }
  }
}

// -------------------- AUTH --------------------
app.get('/api/auth/me', (req, res) => {
  const user = getCurrentUser(req);
  if (!user) return res.json({ user: null });
  const hydrated = hydrateUsers([user], user.id)[0];
  res.json({ user: hydrated });
});

app.post('/api/auth/register', (req, res) => {
  const username = String(req.body.username || '')
    .toLowerCase()
    .trim()
    .replace(/^@/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);
  const displayName = String(req.body.displayName || '').trim().slice(0, 48);
  const email = String(req.body.email || '').trim().slice(0, 120);
  const password = String(req.body.password || '');
  const bio = String(req.body.bio || '').trim().slice(0, 240);
  const palette = ['#7C3AED', '#2563EB', '#FF7A1A', '#9333EA', '#0284C7', '#EA580C', '#4F46E5'];
  const avatarColor = /^#[0-9A-Fa-f]{6}$/.test(req.body.avatarColor || '')
    ? req.body.avatarColor
    : palette[Math.floor(Math.random() * palette.length)];

  if (!username || username.length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters (letters, numbers, underscores).' });
  }
  if (!displayName) return res.status(400).json({ error: 'Display name is required.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

  const existing = db.prepare(`SELECT id FROM users WHERE lower(username) = lower(?)`).get(username);
  if (existing) return res.status(409).json({ error: 'That username is already taken.' });

  const id = generateId('u_');
  const now = Date.now();
  const existingUserCount = db.prepare(`SELECT COUNT(*) as cnt FROM users`).get().cnt;
  const role = existingUserCount === 0 ? 'owner' : 'user';
  db.prepare(
    `INSERT INTO users (id, username, display_name, email, password_hash, bio, avatar_color, role, is_banned, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(id, username, displayName, email, hashPassword(password), bio, avatarColor, role, now);

  const created = db.prepare(`SELECT * FROM users WHERE id = ?`).get(id);
  createSession(res, id);
  res.status(201).json({ user: hydrateUsers([created], id)[0] });
});

app.post('/api/auth/login', (req, res) => {
  const login = String(req.body.username || '').trim().replace(/^@/, '');
  const password = String(req.body.password || '');
  const user = db.prepare(`SELECT * FROM users WHERE lower(username) = lower(?) OR (email != '' AND lower(email) = lower(?))`).get(login, login);
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  if (user.is_banned) {
    return res.status(403).json({ error: 'This account has been suspended.' });
  }
  createSession(res, user.id);
  res.json({ user: hydrateUsers([user], user.id)[0] });
});

app.post('/api/auth/logout', (req, res) => {
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE]) db.prepare(`DELETE FROM sessions WHERE token = ?`).run(cookies[SESSION_COOKIE]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

app.patch(
  '/api/auth/profile',
  requireAuth,
  upload.fields([
    { name: 'avatar', maxCount: 1 },
    { name: 'banner', maxCount: 1 },
  ]),
  (req, res) => {
    const displayName = String(req.body.displayName ?? req.user.display_name).trim().slice(0, 48);
    const bio = String(req.body.bio ?? req.user.bio).trim().slice(0, 240);
    const location = String(req.body.location ?? req.user.location).trim().slice(0, 60);
    const website = String(req.body.website ?? req.user.website).trim().slice(0, 120);
    const avatarColor = /^#[0-9A-Fa-f]{6}$/.test(req.body.avatarColor || '')
      ? req.body.avatarColor
      : req.user.avatar_color;
    const avatarUrl = req.files?.avatar?.[0]
      ? `/media/uploads/${req.files.avatar[0].filename}`
      : req.body.removeAvatar === '1'
        ? null
        : req.user.avatar_url;
    const bannerUrl = req.files?.banner?.[0]
      ? `/media/uploads/${req.files.banner[0].filename}`
      : req.body.removeBanner === '1'
        ? null
        : req.user.banner_url;

    db.prepare(
      `UPDATE users SET display_name = ?, bio = ?, location = ?, website = ?, avatar_color = ?, avatar_url = ?, banner_url = ?
       WHERE id = ?`
    ).run(displayName || req.user.display_name, bio, location, website, avatarColor, avatarUrl, bannerUrl, req.user.id);

    const updated = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.user.id);
    res.json({ user: hydrateUsers([updated], req.user.id)[0] });
  }
);

app.post('/api/auth/password', requireAuth, (req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.user.id);
  if (!verifyPassword(current, row.password_hash)) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }
  db.prepare(`UPDATE users SET password_hash = ? WHERE id = ?`).run(hashPassword(next), req.user.id);
  res.json({ ok: true });
});

// Required for Google Play Store User Account Deletion policy
app.delete('/api/auth/account', requireAuth, (req, res) => {
  const password = String(req.body.password || '');
  const row = db.prepare(`SELECT password_hash FROM users WHERE id = ?`).get(req.user.id);
  if (!verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Password is incorrect. Account was not deleted.' });
  }
  db.prepare(`DELETE FROM users WHERE id = ?`).run(req.user.id);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
});

// -------------------- BADGES (unread DMs + notifications) --------------------
app.get('/api/badges', requireAuth, (req, res) => {
  const unreadNotifs = db.prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`).get(req.user.id).cnt;
  const unreadMessages = db
    .prepare(
      `SELECT COUNT(*) as cnt
       FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
       WHERE m.sender_id != ? AND m.created_at > cm.last_read_at`
    )
    .get(req.user.id, req.user.id).cnt;
  res.json({ unreadNotifs, unreadMessages });
});

// -------------------- USERS / PEOPLE / FOLLOWS --------------------
app.get('/api/users', (req, res) => {
  const viewer = getCurrentUser(req);
  const q = String(req.query.q || '').trim().toLowerCase();
  let sql = `SELECT * FROM users WHERE 1=1`;
  const params = [];
  if (q) {
    sql += ` AND (lower(username) LIKE ? OR lower(display_name) LIKE ? OR lower(bio) LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY created_at DESC LIMIT 60`;
  const rows = db.prepare(sql).all(...params);
  res.json({ users: hydrateUsers(rows, viewer?.id || null) });
});

app.get('/api/users/:username', (req, res) => {
  const viewer = getCurrentUser(req);
  const row = db
    .prepare(`SELECT * FROM users WHERE lower(username) = lower(?) OR id = ?`)
    .get(req.params.username, req.params.username);
  if (!row) return res.status(404).json({ error: 'User not found.' });
  const profile = hydrateUsers([row], viewer?.id || null)[0];
  res.json({ user: profile });
});

app.post('/api/users/:id/follow', requireAuth, (req, res) => {
  const target = db.prepare(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`).get(req.params.id, req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot follow yourself.' });

  const exists = db.prepare(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`).get(req.user.id, target.id);
  if (exists) {
    db.prepare(`DELETE FROM follows WHERE follower_id = ? AND following_id = ?`).run(req.user.id, target.id);
  } else {
    db.prepare(`INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)`).run(req.user.id, target.id, Date.now());
    createNotification({
      userId: target.id,
      actorId: req.user.id,
      type: 'follow',
      entityType: 'user',
      entityId: req.user.username,
      message: `${req.user.display_name} started following you`,
    });
  }
  res.json({ user: hydrateUsers([target], req.user.id)[0] });
});

app.get('/api/users/:id/followers', (req, res) => {
  const viewer = getCurrentUser(req);
  const rows = db
    .prepare(`SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = ? ORDER BY f.created_at DESC`)
    .all(req.params.id);
  res.json({ users: hydrateUsers(rows, viewer?.id || null) });
});

app.get('/api/users/:id/following', (req, res) => {
  const viewer = getCurrentUser(req);
  const rows = db
    .prepare(`SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id WHERE f.follower_id = ? ORDER BY f.created_at DESC`)
    .all(req.params.id);
  res.json({ users: hydrateUsers(rows, viewer?.id || null) });
});

// -------------------- NOTIFICATIONS --------------------
app.get('/api/notifications', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT n.*, u.username as actor_username, u.display_name as actor_display_name, u.avatar_color as actor_avatar_color, u.avatar_url as actor_avatar_url
       FROM notifications n
       LEFT JOIN users u ON u.id = n.actor_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC
       LIMIT 80`
    )
    .all(req.user.id);

  res.json({
    notifications: rows.map((n) => ({
      id: n.id,
      type: n.type,
      entityType: n.entity_type,
      entityId: n.entity_id,
      message: n.message,
      isRead: Boolean(n.is_read),
      createdAt: n.created_at,
      actor: n.actor_id
        ? {
            id: n.actor_id,
            username: n.actor_username,
            displayName: n.actor_display_name,
            avatarColor: n.actor_avatar_color,
            avatarUrl: n.actor_avatar_url || null,
          }
        : null,
    })),
  });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`).run(req.user.id);
  res.json({ ok: true });
});

app.post('/api/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`).run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// -------------------- COMMUNITIES --------------------
app.get('/api/communities', (req, res) => {
  const viewer = getCurrentUser(req);
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  let sql = `SELECT * FROM communities WHERE 1=1`;
  const params = [];
  if (category && category !== 'All') {
    sql += ` AND category = ?`;
    params.push(category);
  }
  if (q) {
    sql += ` AND (lower(name) LIKE ? OR lower(tagline) LIKE ? OR lower(slug) LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY created_at DESC`;
  res.json({ communities: hydrateCommunities(db.prepare(sql).all(...params), viewer?.id || null) });
});

app.get('/api/communities/:slug', (req, res) => {
  const viewer = getCurrentUser(req);
  const row = db.prepare(`SELECT * FROM communities WHERE slug = ? OR id = ?`).get(req.params.slug, req.params.slug);
  if (!row) return res.status(404).json({ error: 'Community not found.' });
  res.json({ community: hydrateCommunities([row], viewer?.id || null)[0] });
});

app.post('/api/communities', requireAuth, upload.single('banner'), (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 48);
  const slug = slugify(req.body.slug || name) || `community-${Date.now()}`;
  const tagline = String(req.body.tagline || '').trim().slice(0, 140);
  const description = String(req.body.description || '').trim().slice(0, 500);
  const category = String(req.body.category || 'Ideas & Debate').trim();
  const color = /^#[0-9A-Fa-f]{6}$/.test(req.body.color || '') ? req.body.color : '#7C3AED';
  const icon = String(req.body.icon || '💬').trim().slice(0, 8);

  let rules = [];
  if (req.body.rules) {
    try {
      const parsed = JSON.parse(req.body.rules);
      if (Array.isArray(parsed)) rules = parsed.map((r) => String(r).trim()).filter(Boolean).slice(0, 8);
    } catch {
      rules = String(req.body.rules).split('\n').map((r) => r.trim()).filter(Boolean).slice(0, 8);
    }
  }

  if (!name || name.length < 3) return res.status(400).json({ error: 'Community name must be at least 3 characters.' });
  if (!tagline) return res.status(400).json({ error: 'Add a short tagline describing your community.' });
  if (db.prepare(`SELECT id FROM communities WHERE slug = ?`).get(slug)) {
    return res.status(409).json({ error: `c/${slug} already exists. Try another name.` });
  }

  const id = generateId('c_');
  const now = Date.now();
  const bannerUrl = req.file ? `/media/uploads/${req.file.filename}` : null;
  db.prepare(
    `INSERT INTO communities (id, slug, name, tagline, description, category, color, icon, banner_url, rules_json, creator_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, slug, name, tagline, description, category, color, icon, bannerUrl, JSON.stringify(rules), req.user.id, now);
  db.prepare(`INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)`).run(id, req.user.id, now);

  res.status(201).json({ community: hydrateCommunities([db.prepare(`SELECT * FROM communities WHERE id = ?`).get(id)], req.user.id)[0] });
});

app.post('/api/communities/:id/join', requireAuth, (req, res) => {
  const comm = db.prepare(`SELECT * FROM communities WHERE id = ? OR slug = ?`).get(req.params.id, req.params.id);
  if (!comm) return res.status(404).json({ error: 'Community not found.' });
  const existing = db.prepare(`SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ?`).get(comm.id, req.user.id);
  if (existing) {
    db.prepare(`DELETE FROM community_members WHERE community_id = ? AND user_id = ?`).run(comm.id, req.user.id);
  } else {
    db.prepare(`INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)`).run(comm.id, req.user.id, Date.now());
  }
  res.json({ community: hydrateCommunities([comm], req.user.id)[0] });
});

// -------------------- POSTS --------------------
app.get('/api/posts', (req, res) => {
  const viewer = getCurrentUser(req);
  const { feed = 'for-you', tone = 'all', community = '', q = '', author = '', tag = '', likedBy = '', mediaOnly = '' } = req.query;

  let sql = `${BASE_POST_SELECT} WHERE 1=1`;
  const params = [];

  if (tone === 'audio-only') {
    sql += ` AND (p.tone = 'audio' OR EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id AND m.kind = 'audio'))`;
  } else if (tone && tone !== 'all') {
    sql += ` AND p.tone = ?`;
    params.push(String(tone));
  }

  if (mediaOnly === '1') {
    sql += ` AND EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id)`;
  }

  if (community) {
    sql += ` AND (c.slug = ? OR c.id = ?)`;
    params.push(String(community), String(community));
  }

  if (author) {
    sql += ` AND (u.id = ? OR lower(u.username) = lower(?))`;
    params.push(String(author), String(author));
  }

  if (likedBy) {
    sql += ` AND EXISTS (SELECT 1 FROM post_reactions r WHERE r.post_id = p.id AND r.user_id = ?)`;
    params.push(String(likedBy));
  }

  if (tag) {
    sql += ` AND EXISTS (SELECT 1 FROM post_hashtags h WHERE h.post_id = p.id AND h.tag = ?)`;
    params.push(String(tag).toLowerCase().replace(/^#/, ''));
  }

  if (feed === 'following') {
    if (!viewer) return res.json({ posts: [] });
    sql += ` AND (
      p.author_id = ?
      OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = p.author_id)
      OR (p.community_id IS NOT NULL AND EXISTS (SELECT 1 FROM community_members cm WHERE cm.community_id = p.community_id AND cm.user_id = ?))
    )`;
    params.push(viewer.id, viewer.id, viewer.id);
  } else if (feed === 'saved') {
    if (!viewer) return res.json({ posts: [] });
    sql += ` AND EXISTS (SELECT 1 FROM bookmarks b WHERE b.post_id = p.id AND b.user_id = ?)`;
    params.push(viewer.id);
  }

  const query = String(q || '').trim().toLowerCase();
  if (query) {
    sql += ` AND (lower(p.title) LIKE ? OR lower(p.body) LIKE ? OR lower(COALESCE(c.name,'')) LIKE ? OR lower(u.display_name) LIKE ? OR lower(u.username) LIKE ?)`;
    params.push(`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`);
  }

  if (viewer) {
    sql += ` AND NOT EXISTS (SELECT 1 FROM blocks bl WHERE bl.blocker_id = ? AND bl.blocked_id = p.author_id)`;
    params.push(viewer.id);
  }
  sql += ` AND u.is_banned = 0`;

  if (feed === 'top') {
    sql += ` ORDER BY ((SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id) * 2 + (SELECT COUNT(*) FROM comments cm WHERE cm.post_id = p.id) * 3) DESC, p.created_at DESC`;
  } else {
    sql += ` ORDER BY p.created_at DESC`;
  }

  sql += ` LIMIT 100`;
  res.json({ posts: hydratePosts(db.prepare(sql).all(...params), viewer?.id || null) });
});

app.get('/api/posts/:id', (req, res) => {
  const viewer = getCurrentUser(req);
  const row = db.prepare(`${BASE_POST_SELECT} WHERE p.id = ?`).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Post not found.' });
  res.json({ post: hydratePosts([row], viewer?.id || null)[0] });
});

app.post(
  '/api/posts',
  requireAuth,
  upload.fields([
    { name: 'images', maxCount: 4 },
    { name: 'audio', maxCount: 1 },
  ]),
  (req, res) => {
    const communityIdRaw = String(req.body.communityId || '').trim();
    let comm = null;
    if (communityIdRaw) {
      comm = db.prepare(`SELECT * FROM communities WHERE id = ? OR slug = ?`).get(communityIdRaw, communityIdRaw);
    }

    const allowedTones = ['thought', 'story', 'critical', 'funny', 'question', 'audio'];
    const tone = allowedTones.includes(req.body.tone) ? req.body.tone : 'thought';
    const title = String(req.body.title || '').trim().slice(0, 140);
    const body = String(req.body.body || '').trim().slice(0, 5000);
    const spoilerNote = String(req.body.spoilerNote || '').trim().slice(0, 120);
    const quotePostId = req.body.quotePostId ? String(req.body.quotePostId).trim() : null;
    const quoted = quotePostId ? db.prepare(`SELECT id, author_id FROM posts WHERE id = ?`).get(quotePostId) : null;

    const imageFiles = req.files?.images || [];
    const audioFiles = req.files?.audio || [];
    if (!body && !title && imageFiles.length === 0 && audioFiles.length === 0 && !quoted) {
      return res.status(400).json({ error: 'Write something or attach a photo or audio note before posting.' });
    }

    const postId = generateId('p_');
    const now = Date.now();
    db.prepare(
      `INSERT INTO posts (id, author_id, community_id, tone, title, body, spoiler_note, quote_post_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(postId, req.user.id, comm ? comm.id : null, tone, title, body || (quoted ? 'Shared this post.' : ''), spoilerNote, quoted ? quoted.id : null, now);

    if (comm) {
      db.prepare(`INSERT OR IGNORE INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)`).run(comm.id, req.user.id, now);
    }

    // Store hashtags
    const tags = extractHashtags(`${title} ${body}`);
    const insTag = db.prepare(`INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)`);
    for (const tag of tags) insTag.run(postId, tag);

    // Media
    const insertMedia = db.prepare(
      `INSERT INTO post_media (id, post_id, kind, url, filename, mime_type, duration_sec, waveform_json, sort_order)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    let sort = 0;
    for (const img of imageFiles) {
      insertMedia.run(generateId('m_'), postId, 'image', `/media/uploads/${img.filename}`, img.originalname || img.filename, img.mimetype, 0, '[]', sort++);
    }
    if (audioFiles.length > 0) {
      const audio = audioFiles[0];
      insertMedia.run(
        generateId('m_'),
        postId,
        'audio',
        `/media/uploads/${audio.filename}`,
        audio.originalname || 'voice-note',
        audio.mimetype,
        Number(req.body.audioDuration) || 0,
        parseWaveform(req.body.audioWaveform, 48),
        sort++
      );
    }

    // Poll
    if (req.body.pollOptions) {
      try {
        const opts = JSON.parse(req.body.pollOptions);
        if (Array.isArray(opts)) {
          const clean = opts.map((o) => String(o).trim().slice(0, 90)).filter(Boolean).slice(0, 4);
          if (clean.length >= 2) {
            const ins = db.prepare(`INSERT INTO poll_options (id, post_id, label, sort_order) VALUES (?, ?, ?, ?)`);
            clean.forEach((label, idx) => ins.run(generateId('po_'), postId, label, idx));
          }
        }
      } catch {}
    }

    if (quoted) {
      createNotification({
        userId: quoted.author_id,
        actorId: req.user.id,
        type: 'quote',
        entityType: 'post',
        entityId: postId,
        message: `${req.user.display_name} quoted your post`,
      });
    }
    handleMentions(`${title} ${body}`, req.user, 'post', postId, 'a post');

    const row = db.prepare(`${BASE_POST_SELECT} WHERE p.id = ?`).get(postId);
    res.status(201).json({ post: hydratePosts([row], req.user.id)[0] });
  }
);

app.patch('/api/posts/:id', requireAuth, (req, res) => {
  const post = db.prepare(`SELECT * FROM posts WHERE id = ?`).get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.author_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own posts.' });
  const title = String(req.body.title ?? post.title).trim().slice(0, 140);
  const body = String(req.body.body ?? post.body).trim().slice(0, 5000);
  db.prepare(`UPDATE posts SET title = ?, body = ?, edited_at = ? WHERE id = ?`).run(title, body, Date.now(), post.id);
  db.prepare(`DELETE FROM post_hashtags WHERE post_id = ?`).run(post.id);
  const insTag = db.prepare(`INSERT OR IGNORE INTO post_hashtags (post_id, tag) VALUES (?, ?)`);
  for (const tag of extractHashtags(`${title} ${body}`)) insTag.run(post.id, tag);
  const row = db.prepare(`${BASE_POST_SELECT} WHERE p.id = ?`).get(post.id);
  res.json({ post: hydratePosts([row], req.user.id)[0] });
});

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const post = db.prepare(`SELECT * FROM posts WHERE id = ?`).get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const isStaff = req.user.role === 'owner' || req.user.role === 'moderator';
  if (post.author_id !== req.user.id && !isStaff) {
    return res.status(403).json({ error: 'You can only delete your own posts.' });
  }
  const media = db.prepare(`SELECT url FROM post_media WHERE post_id = ?`).all(post.id);
  for (const m of media) {
    if (m.url.startsWith('/media/uploads/')) {
      const fp = path.join(UPLOADS_DIR, path.basename(m.url));
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
  }
  db.prepare(`DELETE FROM posts WHERE id = ?`).run(post.id);
  res.json({ ok: true });
});

app.post('/api/posts/:id/react', requireAuth, (req, res) => {
  const allowed = ['heart', 'haha', 'insightful', 'spicy', 'thinking'];
  const reaction = String(req.body.reaction || '');
  if (!allowed.includes(reaction)) return res.status(400).json({ error: 'Invalid reaction.' });
  const post = db.prepare(`SELECT id, author_id, title FROM posts WHERE id = ?`).get(req.params.id);
  if (!post) return res.status(404).json({ error: 'Post not found.' });

  const has = db.prepare(`SELECT 1 FROM post_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?`).get(req.params.id, req.user.id, reaction);
  if (has) {
    db.prepare(`DELETE FROM post_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?`).run(req.params.id, req.user.id, reaction);
  } else {
    db.prepare(`INSERT INTO post_reactions (post_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?)`).run(req.params.id, req.user.id, reaction, Date.now());
    const emojiMap = { heart: '❤️', haha: '😂', insightful: '💡', spicy: '🔥', thinking: '🤔' };
    createNotification({
      userId: post.author_id,
      actorId: req.user.id,
      type: 'react',
      entityType: 'post',
      entityId: post.id,
      message: `${req.user.display_name} reacted ${emojiMap[reaction]} to your post`,
    });
  }
  const row = db.prepare(`${BASE_POST_SELECT} WHERE p.id = ?`).get(req.params.id);
  res.json({ post: hydratePosts([row], req.user.id)[0] });
});

app.post('/api/posts/:id/bookmark', requireAuth, (req, res) => {
  if (!db.prepare(`SELECT 1 FROM posts WHERE id = ?`).get(req.params.id)) return res.status(404).json({ error: 'Post not found.' });
  const has = db.prepare(`SELECT 1 FROM bookmarks WHERE post_id = ? AND user_id = ?`).get(req.params.id, req.user.id);
  if (has) db.prepare(`DELETE FROM bookmarks WHERE post_id = ? AND user_id = ?`).run(req.params.id, req.user.id);
  else db.prepare(`INSERT INTO bookmarks (post_id, user_id, created_at) VALUES (?, ?, ?)`).run(req.params.id, req.user.id, Date.now());
  res.json({ bookmarked: !has });
});

app.post('/api/posts/:id/vote', requireAuth, (req, res) => {
  const optionId = String(req.body.optionId || '');
  if (!db.prepare(`SELECT 1 FROM poll_options WHERE id = ? AND post_id = ?`).get(optionId, req.params.id)) {
    return res.status(400).json({ error: 'Invalid poll option.' });
  }
  db.prepare(
    `INSERT INTO poll_votes (post_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET option_id = excluded.option_id, created_at = excluded.created_at`
  ).run(req.params.id, optionId, req.user.id, Date.now());
  const row = db.prepare(`${BASE_POST_SELECT} WHERE p.id = ?`).get(req.params.id);
  res.json({ post: hydratePosts([row], req.user.id)[0] });
});

// -------------------- COMMENTS --------------------
app.get('/api/posts/:id/comments', (req, res) => {
  const viewer = getCurrentUser(req);
  const rows = db
    .prepare(
      `SELECT cm.*,
         u.username as author_username, u.display_name as author_display_name, u.avatar_color as author_avatar_color, u.avatar_url as author_avatar_url,
         (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = cm.id) as likes_count,
         EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = cm.id AND cl.user_id = ?) as liked
       FROM comments cm
       JOIN users u ON u.id = cm.author_id
       WHERE cm.post_id = ?
       ORDER BY cm.created_at ASC`
    )
    .all(viewer ? viewer.id : '', req.params.id);

  res.json({
    comments: rows.map((c) => {
      let wf = [];
      try { wf = JSON.parse(c.audio_waveform_json || '[]'); } catch {}
      return {
        id: c.id,
        postId: c.post_id,
        parentId: c.parent_id || null,
        body: c.body,
        toneTag: c.tone_tag || '',
        imageUrl: c.image_url || null,
        audioUrl: c.audio_url || null,
        audioDuration: c.audio_duration || 0,
        audioWaveform: wf,
        likesCount: c.likes_count || 0,
        liked: Boolean(c.liked),
        createdAt: c.created_at,
        author: {
          id: c.author_id,
          username: c.author_username,
          displayName: c.author_display_name,
          avatarColor: c.author_avatar_color,
          avatarUrl: c.author_avatar_url || null,
        },
      };
    }),
  });
});

app.post(
  '/api/posts/:id/comments',
  requireAuth,
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'audio', maxCount: 1 },
  ]),
  (req, res) => {
    const post = db.prepare(`SELECT id, author_id FROM posts WHERE id = ?`).get(req.params.id);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const body = String(req.body.body || '').trim().slice(0, 2000);
    const parentId = req.body.parentId ? String(req.body.parentId).trim() : null;
    const toneTag = ['Counter', 'Add-on', 'Joke', 'Support'].includes(req.body.toneTag) ? req.body.toneTag : '';
    const imageFile = req.files?.image?.[0];
    const audioFile = req.files?.audio?.[0];
    if (!body && !imageFile && !audioFile) return res.status(400).json({ error: 'Write a reply or attach media.' });

    let parent = null;
    if (parentId) {
      parent = db.prepare(`SELECT id, author_id FROM comments WHERE id = ? AND post_id = ?`).get(parentId, post.id);
      if (!parent) return res.status(400).json({ error: 'Parent comment not found.' });
    }

    const id = generateId('cm_');
    const now = Date.now();
    const imageUrl = imageFile ? `/media/uploads/${imageFile.filename}` : null;
    const audioUrl = audioFile ? `/media/uploads/${audioFile.filename}` : null;
    const wfJson = audioFile ? parseWaveform(req.body.audioWaveform, 36) : '[]';
    const finalBody = body || (audioFile ? 'Dropped a voice reply.' : '');

    db.prepare(
      `INSERT INTO comments (id, post_id, author_id, parent_id, body, tone_tag, image_url, audio_url, audio_duration, audio_waveform_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, post.id, req.user.id, parentId, finalBody, toneTag, imageUrl, audioUrl, Number(req.body.audioDuration) || 0, wfJson, now);

    if (parent) {
      createNotification({
        userId: parent.author_id,
        actorId: req.user.id,
        type: 'reply',
        entityType: 'post',
        entityId: post.id,
        message: `${req.user.display_name} replied to your comment`,
      });
    } else {
      createNotification({
        userId: post.author_id,
        actorId: req.user.id,
        type: 'comment',
        entityType: 'post',
        entityId: post.id,
        message: `${req.user.display_name} commented on your post`,
      });
    }
    handleMentions(finalBody, req.user, 'post', post.id, 'a comment');

    res.status(201).json({
      comment: {
        id, postId: post.id, parentId, body: finalBody, toneTag, imageUrl, audioUrl,
        audioDuration: Number(req.body.audioDuration) || 0,
        audioWaveform: JSON.parse(wfJson),
        likesCount: 0, liked: false, createdAt: now,
        author: sanitizeUser(req.user),
      },
    });
  }
);

app.post('/api/comments/:id/like', requireAuth, (req, res) => {
  if (!db.prepare(`SELECT id FROM comments WHERE id = ?`).get(req.params.id)) return res.status(404).json({ error: 'Comment not found.' });
  const has = db.prepare(`SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?`).get(req.params.id, req.user.id);
  if (has) db.prepare(`DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?`).run(req.params.id, req.user.id);
  else db.prepare(`INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)`).run(req.params.id, req.user.id, Date.now());
  const cnt = db.prepare(`SELECT COUNT(*) as cnt FROM comment_likes WHERE comment_id = ?`).get(req.params.id).cnt;
  res.json({ liked: !has, likesCount: cnt });
});

app.delete('/api/comments/:id', requireAuth, (req, res) => {
  const c = db.prepare(`SELECT * FROM comments WHERE id = ?`).get(req.params.id);
  if (!c) return res.status(404).json({ error: 'Comment not found.' });
  if (c.author_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own comments.' });
  db.prepare(`DELETE FROM comments WHERE id = ?`).run(c.id);
  res.json({ ok: true });
});

// -------------------- GROUPS & CONVERSATIONS / DMs --------------------
app.get('/api/groups', (req, res) => {
  const viewer = getCurrentUser(req);
  const q = String(req.query.q || '').trim().toLowerCase();
  const mineOnly = req.query.mine === '1';

  let sql = `SELECT * FROM conversations WHERE kind = 'group'`;
  const params = [];
  if (mineOnly) {
    if (!viewer) return res.json({ groups: [] });
    sql += ` AND EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = conversations.id AND cm.user_id = ?)`;
    params.push(viewer.id);
  } else if (viewer) {
    sql += ` AND (is_public = 1 OR EXISTS (SELECT 1 FROM conversation_members cm WHERE cm.conversation_id = conversations.id AND cm.user_id = ?))`;
    params.push(viewer.id);
  } else {
    sql += ` AND is_public = 1`;
  }
  if (q) {
    sql += ` AND (lower(name) LIKE ? OR lower(description) LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY created_at DESC`;
  res.json({ groups: hydrateConversations(db.prepare(sql).all(...params), viewer?.id || null) });
});

app.post('/api/groups', requireAuth, (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 56);
  const description = String(req.body.description || '').trim().slice(0, 320);
  const icon = String(req.body.icon || '👥').trim().slice(0, 8);
  const color = /^#[0-9A-Fa-f]{6}$/.test(req.body.color || '') ? req.body.color : '#7C3AED';
  const isPublic = req.body.isPublic !== false ? 1 : 0;
  const memberIds = Array.isArray(req.body.memberIds) ? req.body.memberIds.map(String) : [];

  if (!name || name.length < 2) return res.status(400).json({ error: 'Group name must be at least 2 characters.' });

  const id = generateId('g_');
  const inviteCode = generateInviteCode();
  const now = Date.now();
  db.prepare(
    `INSERT INTO conversations (id, kind, name, description, icon, color, is_public, invite_code, owner_id, created_at)
     VALUES (?, 'group', ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(id, name, description, icon, color, isPublic, inviteCode, req.user.id, now);

  const insMember = db.prepare(`INSERT OR IGNORE INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, ?, ?, ?)`);
  insMember.run(id, req.user.id, 'owner', now, now);

  for (const uid of memberIds) {
    if (uid !== req.user.id && db.prepare(`SELECT 1 FROM users WHERE id = ?`).get(uid)) {
      insMember.run(id, uid, 'member', 0, now);
      createNotification({
        userId: uid,
        actorId: req.user.id,
        type: 'group_join',
        entityType: 'conversation',
        entityId: id,
        message: `${req.user.display_name} added you to group "${name}"`,
      });
    }
  }

  const created = db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id);
  res.status(201).json({ group: hydrateConversations([created], req.user.id)[0] });
});

app.post('/api/groups/join-code', requireAuth, (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Enter an invite code.' });
  const group = db.prepare(`SELECT * FROM conversations WHERE kind = 'group' AND upper(invite_code) = ?`).get(code);
  if (!group) return res.status(404).json({ error: 'No group found with that invite code.' });

  const exists = db.prepare(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`).get(group.id, req.user.id);
  if (!exists) {
    db.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`).run(group.id, req.user.id, Date.now());
    createNotification({
      userId: group.owner_id,
      actorId: req.user.id,
      type: 'group_join',
      entityType: 'conversation',
      entityId: group.id,
      message: `${req.user.display_name} joined your group "${group.name}"`,
    });
  }
  res.json({ group: hydrateConversations([group], req.user.id)[0] });
});

app.post('/api/groups/:id/join', requireAuth, (req, res) => {
  const group = db.prepare(`SELECT * FROM conversations WHERE id = ? AND kind = 'group'`).get(req.params.id);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  const exists = db.prepare(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`).get(group.id, req.user.id);
  if (exists) {
    if (group.owner_id === req.user.id) return res.status(400).json({ error: 'Owners cannot leave their own group — delete it instead.' });
    db.prepare(`DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?`).run(group.id, req.user.id);
  } else {
    if (!group.is_public) return res.status(403).json({ error: 'This group is private. Use an invite code to join.' });
    db.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`).run(group.id, req.user.id, Date.now());
    createNotification({
      userId: group.owner_id,
      actorId: req.user.id,
      type: 'group_join',
      entityType: 'conversation',
      entityId: group.id,
      message: `${req.user.display_name} joined "${group.name}"`,
    });
  }
  res.json({ group: hydrateConversations([group], req.user.id)[0] });
});

app.delete('/api/groups/:id', requireAuth, (req, res) => {
  const group = db.prepare(`SELECT * FROM conversations WHERE id = ? AND kind = 'group'`).get(req.params.id);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  if (group.owner_id !== req.user.id) return res.status(403).json({ error: 'Only the group owner can delete this group.' });
  db.prepare(`DELETE FROM conversations WHERE id = ?`).run(group.id);
  res.json({ ok: true });
});

app.get('/api/conversations', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.*
       FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id
       WHERE cm.user_id = ?
       ORDER BY COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id), c.created_at) DESC`
    )
    .all(req.user.id);
  res.json({ conversations: hydrateConversations(rows, req.user.id) });
});

app.post('/api/conversations/dm', requireAuth, (req, res) => {
  const targetId = String(req.body.userId || '').trim();
  const target = db.prepare(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`).get(targetId, targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot message yourself.' });
  const isBlocked = db
    .prepare(`SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`)
    .get(req.user.id, target.id, target.id, req.user.id);
  if (isBlocked) return res.status(403).json({ error: 'Messaging is unavailable between blocked users.' });

  const existing = db
    .prepare(
      `SELECT c.* FROM conversations c
       JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
       JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
       WHERE c.kind = 'dm'
       LIMIT 1`
    )
    .get(req.user.id, target.id);

  if (existing) return res.json({ conversation: hydrateConversations([existing], req.user.id)[0] });

  const id = generateId('dm_');
  const now = Date.now();
  db.prepare(`INSERT INTO conversations (id, kind, name, created_at) VALUES (?, 'dm', '', ?)`).run(id, now);
  db.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', ?, ?)`).run(id, req.user.id, now, now);
  db.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`).run(id, target.id, now);

  const created = db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id);
  res.status(201).json({ conversation: hydrateConversations([created], req.user.id)[0] });
});

app.get('/api/conversations/:id/messages', requireAuth, (req, res) => {
  const member = db.prepare(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`).get(req.params.id, req.user.id);
  if (!member) return res.status(403).json({ error: 'Join this conversation to view messages.' });

  const rows = db
    .prepare(
      `SELECT m.*,
         u.username as sender_username, u.display_name as sender_display_name, u.avatar_color as sender_avatar_color, u.avatar_url as sender_avatar_url,
         rm.body as reply_body, ru.display_name as reply_sender_name
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at ASC
       LIMIT 200`
    )
    .all(req.params.id);

  // Mark as read
  db.prepare(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`).run(Date.now(), req.params.id, req.user.id);

  res.json({
    messages: rows.map((m) => {
      let wf = [];
      try { wf = JSON.parse(m.audio_waveform_json || '[]'); } catch {}
      return {
        id: m.id,
        conversationId: m.conversation_id,
        body: m.body || '',
        imageUrl: m.image_url || null,
        audioUrl: m.audio_url || null,
        audioDuration: m.audio_duration || 0,
        audioWaveform: wf,
        createdAt: m.created_at,
        replyTo: m.reply_to_id
          ? { id: m.reply_to_id, body: m.reply_body || 'Media message', senderName: m.reply_sender_name || 'Someone' }
          : null,
        sender: {
          id: m.sender_id,
          username: m.sender_username,
          displayName: m.sender_display_name,
          avatarColor: m.sender_avatar_color,
          avatarUrl: m.sender_avatar_url || null,
        },
      };
    }),
  });
});

app.post(
  '/api/conversations/:id/messages',
  requireAuth,
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'audio', maxCount: 1 },
  ]),
  (req, res) => {
    const member = db.prepare(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`).get(req.params.id, req.user.id);
    if (!member) return res.status(403).json({ error: 'You are not a member of this conversation.' });

    const body = String(req.body.body || '').trim().slice(0, 2000);
    const replyToId = req.body.replyToId ? String(req.body.replyToId).trim() : null;
    const imageFile = req.files?.image?.[0];
    const audioFile = req.files?.audio?.[0];
    if (!body && !imageFile && !audioFile) return res.status(400).json({ error: 'Write a message or attach a photo or voice note.' });

    const id = generateId('msg_');
    const now = Date.now();
    const imageUrl = imageFile ? `/media/uploads/${imageFile.filename}` : null;
    const audioUrl = audioFile ? `/media/uploads/${audioFile.filename}` : null;
    const wfJson = audioFile ? parseWaveform(req.body.audioWaveform, 32) : '[]';
    const dur = Number(req.body.audioDuration) || 0;

    db.prepare(
      `INSERT INTO messages (id, conversation_id, sender_id, body, image_url, audio_url, audio_duration, audio_waveform_json, reply_to_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, req.params.id, req.user.id, body, imageUrl, audioUrl, dur, wfJson, replyToId, now);

    db.prepare(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`).run(now, req.params.id, req.user.id);

    let replyTo = null;
    if (replyToId) {
      const rm = db.prepare(`SELECT m.id, m.body, u.display_name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`).get(replyToId);
      if (rm) replyTo = { id: rm.id, body: rm.body || 'Media message', senderName: rm.display_name };
    }

    res.status(201).json({
      message: {
        id, conversationId: req.params.id, body, imageUrl, audioUrl,
        audioDuration: dur, audioWaveform: JSON.parse(wfJson), createdAt: now,
        replyTo,
        sender: sanitizeUser(req.user),
      },
    });
  }
);

app.post('/api/conversations/:id/read', requireAuth, (req, res) => {
  db.prepare(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`).run(Date.now(), req.params.id, req.user.id);
  res.json({ ok: true });
});

app.delete('/api/messages/:id', requireAuth, (req, res) => {
  const m = db.prepare(`SELECT * FROM messages WHERE id = ?`).get(req.params.id);
  if (!m) return res.status(404).json({ error: 'Message not found.' });
  if (m.sender_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own messages.' });
  db.prepare(`DELETE FROM messages WHERE id = ?`).run(m.id);
  res.json({ ok: true });
});

// -------------------- BLOCKS, REPORTS & SAFETY --------------------
app.post('/api/users/:id/block', requireAuth, (req, res) => {
  const target = db.prepare(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`).get(req.params.id, req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot block yourself.' });

  const exists = db.prepare(`SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?`).get(req.user.id, target.id);
  if (exists) {
    db.prepare(`DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`).run(req.user.id, target.id);
  } else {
    db.prepare(`INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`).run(req.user.id, target.id, Date.now());
    db.prepare(`DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`).run(
      req.user.id, target.id, target.id, req.user.id
    );
  }
  res.json({ blocked: !exists, user: hydrateUsers([target], req.user.id)[0] });
});

app.get('/api/blocks', requireAuth, (req, res) => {
  const rows = db
    .prepare(`SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`)
    .all(req.user.id);
  res.json({ users: hydrateUsers(rows, req.user.id) });
});

app.post('/api/reports', requireAuth, (req, res) => {
  const targetType = ['post', 'user', 'comment'].includes(req.body.targetType) ? req.body.targetType : 'post';
  const targetId = String(req.body.targetId || '').trim();
  const reason = String(req.body.reason || 'Inappropriate content').trim().slice(0, 80);
  const details = String(req.body.details || '').trim().slice(0, 500);
  if (!targetId) return res.status(400).json({ error: 'Missing report target.' });

  const id = generateId('rep_');
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`
  ).run(id, req.user.id, targetType, targetId, reason, details, Date.now());

  // Notify owners & moderators
  const staff = db.prepare(`SELECT id FROM users WHERE role IN ('owner', 'moderator')`).all();
  for (const s of staff) {
    createNotification({
      userId: s.id,
      actorId: req.user.id,
      type: 'report',
      entityType: 'admin',
      entityId: id,
      message: `New ${targetType} report: ${reason}`,
    });
  }
  res.status(201).json({ ok: true, id });
});

// -------------------- PUBLIC SITE SETTINGS & SEO --------------------
app.get('/api/settings', (_req, res) => {
  const rows = db.prepare(`SELECT key, value FROM site_settings`).all();
  const settings = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  res.json({ settings });
});

app.get('/sitemap.xml', (req, res) => {
  const origin = process.env.PUBLIC_URL
    ? process.env.PUBLIC_URL.replace(/\/$/, '')
    : `${req.protocol}://${req.get('host')}`;
  const comms = db.prepare(`SELECT slug, created_at FROM communities ORDER BY created_at DESC LIMIT 200`).all();
  const posts = db.prepare(`SELECT id, created_at FROM posts ORDER BY created_at DESC LIMIT 500`).all();
  const urls = [
    `<url><loc>${origin}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ...comms.map((c) => `<url><loc>${origin}/?community=${encodeURIComponent(c.slug)}</loc><lastmod>${new Date(c.created_at).toISOString()}</lastmod><priority>0.8</priority></url>`),
    ...posts.map((p) => `<url><loc>${origin}/?post=${encodeURIComponent(p.id)}</loc><lastmod>${new Date(p.created_at).toISOString()}</lastmod><priority>0.7</priority></url>`),
  ];
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
});

// -------------------- OWNER / MODERATOR CONSOLE --------------------
app.get('/api/admin/overview', requireStaff, (_req, res) => {
  const stats = {
    users: db.prepare(`SELECT COUNT(*) as cnt FROM users`).get().cnt,
    posts: db.prepare(`SELECT COUNT(*) as cnt FROM posts`).get().cnt,
    communities: db.prepare(`SELECT COUNT(*) as cnt FROM communities`).get().cnt,
    groups: db.prepare(`SELECT COUNT(*) as cnt FROM conversations WHERE kind = 'group'`).get().cnt,
    messages: db.prepare(`SELECT COUNT(*) as cnt FROM messages`).get().cnt,
    openReports: db.prepare(`SELECT COUNT(*) as cnt FROM reports WHERE status = 'open'`).get().cnt,
  };
  const announcement = db.prepare(`SELECT value FROM site_settings WHERE key = 'announcement'`).get()?.value || '';
  res.json({ stats, announcement });
});

app.get('/api/admin/users', requireStaff, (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let sql = `SELECT * FROM users`;
  const params = [];
  if (q) {
    sql += ` WHERE lower(username) LIKE ? OR lower(display_name) LIKE ? OR lower(email) LIKE ?`;
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY created_at ASC LIMIT 200`;
  res.json({ users: hydrateUsers(db.prepare(sql).all(...params), req.user.id) });
});

app.post('/api/admin/users/:id/ban', requireStaff, (req, res) => {
  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'owner') return res.status(403).json({ error: 'The owner account cannot be suspended.' });
  const next = target.is_banned ? 0 : 1;
  db.prepare(`UPDATE users SET is_banned = ? WHERE id = ?`).run(next, target.id);
  if (next === 1) db.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(target.id);
  res.json({ user: hydrateUsers([db.prepare(`SELECT * FROM users WHERE id = ?`).get(target.id)], req.user.id)[0] });
});

app.post('/api/admin/users/:id/role', requireOwner, (req, res) => {
  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'owner') return res.status(400).json({ error: 'Owner role cannot be changed.' });
  const role = req.body.role === 'moderator' ? 'moderator' : 'user';
  db.prepare(`UPDATE users SET role = ? WHERE id = ?`).run(role, target.id);
  res.json({ user: hydrateUsers([db.prepare(`SELECT * FROM users WHERE id = ?`).get(target.id)], req.user.id)[0] });
});

app.get('/api/admin/reports', requireStaff, (_req, res) => {
  const rows = db
    .prepare(
      `SELECT r.*, u.username as reporter_username, u.display_name as reporter_display_name
       FROM reports r
       JOIN users u ON u.id = r.reporter_id
       ORDER BY (CASE r.status WHEN 'open' THEN 0 ELSE 1 END), r.created_at DESC
       LIMIT 100`
    )
    .all();

  const reports = rows.map((r) => {
    let preview = '';
    if (r.target_type === 'post') {
      const p = db.prepare(`SELECT title, body FROM posts WHERE id = ?`).get(r.target_id);
      preview = p ? (p.title || p.body).slice(0, 140) : '[Deleted post]';
    } else if (r.target_type === 'user') {
      const tu = db.prepare(`SELECT username, display_name FROM users WHERE id = ?`).get(r.target_id);
      preview = tu ? `${tu.display_name} (@${tu.username})` : '[Deleted user]';
    } else if (r.target_type === 'comment') {
      const cm = db.prepare(`SELECT body FROM comments WHERE id = ?`).get(r.target_id);
      preview = cm ? cm.body.slice(0, 140) : '[Deleted comment]';
    }
    return {
      id: r.id,
      targetType: r.target_type,
      targetId: r.target_id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      preview,
      createdAt: r.created_at,
      reporter: { username: r.reporter_username, displayName: r.reporter_display_name },
    };
  });
  res.json({ reports });
});

app.patch('/api/admin/reports/:id', requireStaff, (req, res) => {
  const status = ['resolved', 'dismissed', 'open'].includes(req.body.status) ? req.body.status : 'resolved';
  db.prepare(`UPDATE reports SET status = ?, reviewed_by = ? WHERE id = ?`).run(status, req.user.id, req.params.id);
  if (req.body.deleteTarget) {
    const rep = db.prepare(`SELECT target_type, target_id FROM reports WHERE id = ?`).get(req.params.id);
    if (rep?.target_type === 'post') db.prepare(`DELETE FROM posts WHERE id = ?`).run(rep.target_id);
    if (rep?.target_type === 'comment') db.prepare(`DELETE FROM comments WHERE id = ?`).run(rep.target_id);
  }
  res.json({ ok: true });
});

app.patch('/api/admin/settings', requireOwner, (req, res) => {
  const announcement = String(req.body.announcement ?? '').trim().slice(0, 280);
  db.prepare(
    `INSERT INTO site_settings (key, value) VALUES ('announcement', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(announcement);
  res.json({ announcement });
});

// -------------------- DISCOVER --------------------
app.get('/api/discover', (req, res) => {
  const viewer = getCurrentUser(req);
  const hotDebatesRows = db
    .prepare(
      `${BASE_POST_SELECT}
       WHERE p.tone IN ('critical', 'question')
       ORDER BY ((SELECT COUNT(*) FROM comments cm WHERE cm.post_id = p.id) * 3 + (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id)) DESC, p.created_at DESC
       LIMIT 3`
    )
    .all();

  const audioRows = db
    .prepare(
      `${BASE_POST_SELECT}
       WHERE EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id AND m.kind = 'audio')
       ORDER BY p.created_at DESC
       LIMIT 4`
    )
    .all();

  const topCommRows = db
    .prepare(
      `SELECT c.*, (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id) as mc
       FROM communities c ORDER BY mc DESC, c.created_at DESC LIMIT 4`
    )
    .all();

  const trendingTags = db
    .prepare(`SELECT tag, COUNT(*) as count FROM post_hashtags GROUP BY tag ORDER BY count DESC LIMIT 8`)
    .all();

  const suggestedUsersRows = db
    .prepare(`SELECT * FROM users ${viewer ? 'WHERE id != ?' : ''} ORDER BY created_at DESC LIMIT 4`)
    .all(...(viewer ? [viewer.id] : []));

  res.json({
    hotDebates: hydratePosts(hotDebatesRows, viewer?.id || null),
    audioHighlights: hydratePosts(audioRows, viewer?.id || null),
    topCommunities: hydrateCommunities(topCommRows, viewer?.id || null),
    trendingTags,
    suggestedUsers: hydrateUsers(suggestedUsersRows, viewer?.id || null),
  });
});

app.use((err, _req, res, _next) => {
  console.error('Server error:', err.message);
  res.status(400).json({ error: err.message || 'Something went wrong.' });
});

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/') || req.path.startsWith('/media/')) return res.status(404).json({ error: 'Not found' });
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Logiveil server running at http://localhost:${PORT}`);
});
