import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db,
  isPostgres,
  initSchema,
  hashPassword,
  verifyPassword,
  generateId,
  generateInviteCode,
  extractHashtags,
  extractMentions,
  createNotification,
  SEED_MEDIA_DIR,
} from './db.js';
import {
  UPLOADS_DIR,
  isCloudStorage,
  saveUploadedFile,
  deleteUploadedUrl,
  ensureStorageBucket,
} from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, '..', 'dist');

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const PORT = Number(process.env.PORT || 3456);
const SESSION_COOKIE = 'logiveil_session';

// Security headers (HSTS, MIME protection, safe referrer, clickjacking guard)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), geolocation=(), microphone=(self)');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});

app.use(express.json({ limit: '5mb' }));

// Async wrapper so Express 4 catches rejected promises cleanly
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const num = (v) => Number(v || 0);

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    name: 'Logiveil',
    database: isPostgres ? 'postgresql' : 'sqlite',
    mediaStorage: isCloudStorage ? 'supabase-storage' : 'local',
    time: Date.now(),
  });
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

async function getCurrentUser(req) {
  const cookies = parseCookies(req);
  const auth = req.headers.authorization || '';
  const token = cookies[SESSION_COOKIE] || (auth.startsWith('Bearer ') ? auth.slice(7).trim() : '');
  if (!token) return null;
  const row = await db.get(
    `SELECT u.id, u.username, u.display_name, u.email, u.bio, u.location, u.website, u.avatar_color, u.avatar_url, u.banner_url, u.role, u.is_banned, u.referral_code, u.created_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > ? AND u.is_banned = 0`,
    [token, Date.now()]
  );
  return row || null;
}

async function createSession(res, userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  const expires = now + 30 * 24 * 60 * 60 * 1000;
  await db.run(`INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`, [
    token,
    userId,
    now,
    expires,
  ]);
  const isProd = process.env.NODE_ENV === 'production';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax;${isProd ? ' Secure;' : ''} Max-Age=${30 * 24 * 60 * 60}`
  );
  return token;
}

const requireAuth = wrap(async (req, res, next) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  req.user = user;
  next();
});

const requireStaff = wrap(async (req, res, next) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (user.role !== 'owner' && user.role !== 'moderator') {
    return res.status(403).json({ error: 'Owner or moderator access required.' });
  }
  req.user = user;
  next();
});

const requireOwner = wrap(async (req, res, next) => {
  const user = await getCurrentUser(req);
  if (!user) return res.status(401).json({ error: 'Please sign in to continue.' });
  if (user.role !== 'owner') {
    return res.status(403).json({ error: 'Owner access required.' });
  }
  req.user = user;
  next();
});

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
    isBanned: Boolean(num(u.is_banned)),
    referralCode: u.referral_code || '',
    createdAt: num(u.created_at),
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

async function hydrateUsers(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const followers = await db.all(`SELECT following_id as uid, COUNT(*) as cnt FROM follows WHERE following_id IN (${ph}) GROUP BY following_id`, ids);
  const following = await db.all(`SELECT follower_id as uid, COUNT(*) as cnt FROM follows WHERE follower_id IN (${ph}) GROUP BY follower_id`, ids);
  const posts = await db.all(`SELECT author_id as uid, COUNT(*) as cnt FROM posts WHERE author_id IN (${ph}) GROUP BY author_id`, ids);
  const referrals = await db.all(`SELECT referred_by as uid, COUNT(*) as cnt FROM users WHERE referred_by IN (${ph}) GROUP BY referred_by`, ids);
  const viewerFollows = viewerId
    ? await db.all(`SELECT following_id FROM follows WHERE follower_id = ? AND following_id IN (${ph})`, [viewerId, ...ids])
    : [];
  const viewerBlocks = viewerId
    ? await db.all(`SELECT blocked_id FROM blocks WHERE blocker_id = ? AND blocked_id IN (${ph})`, [viewerId, ...ids])
    : [];

  const flMap = new Map(followers.map((x) => [x.uid, num(x.cnt)]));
  const fgMap = new Map(following.map((x) => [x.uid, num(x.cnt)]));
  const pMap = new Map(posts.map((x) => [x.uid, num(x.cnt)]));
  const refMap = new Map(referrals.map((x) => [x.uid, num(x.cnt)]));
  const vfSet = new Set(viewerFollows.map((x) => x.following_id));
  const vbSet = new Set(viewerBlocks.map((x) => x.blocked_id));

  return rows.map((u) =>
    sanitizeUser(u, {
      followerCount: flMap.get(u.id) || 0,
      followingCount: fgMap.get(u.id) || 0,
      postCount: pMap.get(u.id) || 0,
      referralCount: refMap.get(u.id) || 0,
      isFollowing: vfSet.has(u.id),
      isBlocked: vbSet.has(u.id),
    })
  );
}

app.use('/media/seed', express.static(SEED_MEDIA_DIR, { maxAge: '1h' }));
app.use('/media/uploads', express.static(UPLOADS_DIR, { maxAge: '1h' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, cb) => {
    if (
      !file.mimetype.startsWith('image/') &&
      !file.mimetype.startsWith('audio/') &&
      !file.mimetype.startsWith('video/')
    ) {
      return cb(new Error('Only image, audio, and video files are supported.'));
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

async function hydratePosts(rows, viewerId, includeQuotes = true) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');

  const mediaRows = await db.all(`SELECT * FROM post_media WHERE post_id IN (${ph}) ORDER BY sort_order ASC`, ids);
  const rxRows = await db.all(`SELECT post_id, reaction, COUNT(*) as cnt FROM post_reactions WHERE post_id IN (${ph}) GROUP BY post_id, reaction`, ids);
  const viewerRxRows = viewerId ? await db.all(`SELECT post_id, reaction FROM post_reactions WHERE post_id IN (${ph}) AND user_id = ?`, [...ids, viewerId]) : [];
  const commentCounts = await db.all(`SELECT post_id, COUNT(*) as cnt FROM comments WHERE post_id IN (${ph}) GROUP BY post_id`, ids);
  const bookmarkRows = viewerId ? await db.all(`SELECT post_id FROM bookmarks WHERE post_id IN (${ph}) AND user_id = ?`, [...ids, viewerId]) : [];
  const pollOpts = await db.all(`SELECT * FROM poll_options WHERE post_id IN (${ph}) ORDER BY sort_order ASC`, ids);
  const pollVotes = await db.all(`SELECT post_id, option_id, COUNT(*) as cnt FROM poll_votes WHERE post_id IN (${ph}) GROUP BY post_id, option_id`, ids);
  const viewerPollVotes = viewerId ? await db.all(`SELECT post_id, option_id FROM poll_votes WHERE post_id IN (${ph}) AND user_id = ?`, [...ids, viewerId]) : [];

  const quoteIds = includeQuotes ? [...new Set(rows.map((r) => r.quote_post_id).filter(Boolean))] : [];
  const quoteMap = new Map();
  if (quoteIds.length) {
    const qph = quoteIds.map(() => '?').join(',');
    const qRows = await db.all(`${BASE_POST_SELECT} WHERE p.id IN (${qph})`, quoteIds);
    for (const qp of await hydratePosts(qRows, viewerId, false)) {
      quoteMap.set(qp.id, qp);
    }
  }

  const mediaMap = new Map();
  for (const m of mediaRows) {
    if (!mediaMap.has(m.post_id)) mediaMap.set(m.post_id, []);
    let waveform = [];
    try { waveform = JSON.parse(m.waveform_json || '[]'); } catch {}
    mediaMap.get(m.post_id).push({
      id: m.id, kind: m.kind, url: m.url, filename: m.filename, mimeType: m.mime_type, durationSec: num(m.duration_sec), waveform,
    });
  }

  const rxMap = new Map();
  for (const r of rxRows) {
    if (!rxMap.has(r.post_id)) rxMap.set(r.post_id, {});
    rxMap.get(r.post_id)[r.reaction] = num(r.cnt);
  }
  const viewerRxMap = new Map();
  for (const r of viewerRxRows) {
    if (!viewerRxMap.has(r.post_id)) viewerRxMap.set(r.post_id, []);
    viewerRxMap.get(r.post_id).push(r.reaction);
  }
  const cmCountMap = new Map(commentCounts.map((c) => [c.post_id, num(c.cnt)]));
  const bmSet = new Set(bookmarkRows.map((b) => b.post_id));

  const pollMap = new Map();
  const voteCountMap = new Map(pollVotes.map((v) => [`${v.post_id}:${v.option_id}`, num(v.cnt)]));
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
      editedAt: r.edited_at ? num(r.edited_at) : null,
      createdAt: num(r.created_at),
      author: {
        id: r.author_id,
        username: r.author_username,
        displayName: r.author_display_name,
        avatarColor: r.author_avatar_color,
        avatarUrl: r.author_avatar_url || null,
        role: r.author_role || 'user',
      },
      community: r.community_id
        ? { id: r.community_id, slug: r.community_slug, name: r.community_name, color: r.community_color, icon: r.community_icon }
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

async function hydrateCommunities(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const memberCounts = await db.all(`SELECT community_id, COUNT(*) as cnt FROM community_members WHERE community_id IN (${ph}) GROUP BY community_id`, ids);
  const postCounts = await db.all(`SELECT community_id, COUNT(*) as cnt FROM posts WHERE community_id IN (${ph}) GROUP BY community_id`, ids);
  const joinedRows = viewerId ? await db.all(`SELECT community_id FROM community_members WHERE community_id IN (${ph}) AND user_id = ?`, [...ids, viewerId]) : [];

  const mMap = new Map(memberCounts.map((m) => [m.community_id, num(m.cnt)]));
  const pMap = new Map(postCounts.map((p) => [p.community_id, num(p.cnt)]));
  const jSet = new Set(joinedRows.map((j) => j.community_id));

  return rows.map((c) => {
    let rules = [];
    try { rules = JSON.parse(c.rules_json || '[]'); } catch {}
    return {
      id: c.id, slug: c.slug, name: c.name, tagline: c.tagline, description: c.description || '',
      category: c.category, color: c.color, icon: c.icon, bannerUrl: c.banner_url || null,
      rules, creatorId: c.creator_id, createdAt: num(c.created_at),
      memberCount: mMap.get(c.id) || 0, postCount: pMap.get(c.id) || 0, joined: jSet.has(c.id),
    };
  });
}

async function hydrateConversations(rows, viewerId) {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  const ph = ids.map(() => '?').join(',');
  const members = await db.all(
    `SELECT cm.conversation_id, cm.role, cm.last_read_at, u.id, u.username, u.display_name, u.avatar_color, u.avatar_url
     FROM conversation_members cm
     JOIN users u ON u.id = cm.user_id
     WHERE cm.conversation_id IN (${ph})`,
    ids
  );

  const memberMap = new Map();
  for (const m of members) {
    if (!memberMap.has(m.conversation_id)) memberMap.set(m.conversation_id, []);
    memberMap.get(m.conversation_id).push({
      id: m.id, username: m.username, displayName: m.display_name,
      avatarColor: m.avatar_color, avatarUrl: m.avatar_url || null,
      role: m.role, lastReadAt: num(m.last_read_at),
    });
  }

  const out = [];
  for (const c of rows) {
    const mList = memberMap.get(c.id) || [];
    const viewerMember = mList.find((m) => m.id === viewerId);
    const other = c.kind === 'dm' ? mList.find((m) => m.id !== viewerId) || mList[0] || null : null;
    const lastMsg = await db.get(
      `SELECT m.*, u.display_name as sender_name
       FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ?
       ORDER BY m.created_at DESC LIMIT 1`,
      [c.id]
    );
    const unreadRow = viewerMember
      ? await db.get(
          `SELECT COUNT(*) as cnt FROM messages WHERE conversation_id = ? AND sender_id != ? AND created_at > ?`,
          [c.id, viewerId, viewerMember.lastReadAt || 0]
        )
      : { cnt: 0 };

    out.push({
      id: c.id,
      kind: c.kind,
      name: c.kind === 'dm' ? other?.displayName || 'Direct Message' : c.name,
      description: c.description || '',
      icon: c.icon || '👥',
      color: c.color || '#7C3AED',
      avatarUrl: c.kind === 'dm' ? other?.avatarUrl || null : c.avatar_url || null,
      isPublic: Boolean(num(c.is_public)),
      inviteCode: viewerMember ? c.invite_code : null,
      ownerId: c.owner_id,
      createdAt: num(c.created_at),
      members: mList,
      memberCount: mList.length,
      joined: Boolean(viewerMember),
      otherUser: other,
      unreadCount: num(unreadRow?.cnt),
      lastMessage: lastMsg
        ? {
            id: lastMsg.id,
            body: lastMsg.body,
            hasImage: Boolean(lastMsg.image_url),
            hasAudio: Boolean(lastMsg.audio_url),
            senderId: lastMsg.sender_id,
            senderName: lastMsg.sender_name,
            createdAt: num(lastMsg.created_at),
          }
        : null,
    });
  }
  return out;
}

async function handleMentions(text, actor, entityType, entityId, label) {
  for (const h of extractMentions(text)) {
    const target = await db.get(`SELECT id FROM users WHERE lower(username) = lower(?)`, [h]);
    if (target && target.id !== actor.id) {
      await createNotification({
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
app.get('/api/auth/me', wrap(async (req, res) => {
  const user = await getCurrentUser(req);
  if (!user) return res.json({ user: null });
  res.json({ user: (await hydrateUsers([user], user.id))[0] });
}));

app.post('/api/auth/register', wrap(async (req, res) => {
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

  const existing = await db.get(`SELECT id FROM users WHERE lower(username) = lower(?)`, [username]);
  if (existing) return res.status(409).json({ error: 'That username is already taken.' });

  const id = generateId('u_');
  const now = Date.now();
  const countRow = await db.get(`SELECT COUNT(*) as cnt FROM users`);
  const role = num(countRow?.cnt) === 0 ? 'owner' : 'user';
  const myRefCode = generateInviteCode();

  let referredById = null;
  const incomingRef = String(req.body.referralCode || '').trim().toUpperCase();
  if (incomingRef) {
    const inviter = await db.get(`SELECT id, display_name FROM users WHERE upper(referral_code) = ?`, [incomingRef]);
    if (inviter) referredById = inviter.id;
  }

  await db.run(
    `INSERT INTO users (id, username, display_name, email, password_hash, bio, avatar_color, role, is_banned, referral_code, referred_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
    [id, username, displayName, email, hashPassword(password), bio, avatarColor, role, myRefCode, referredById, now]
  );

  if (referredById) {
    await createNotification({
      userId: referredById,
      actorId: id,
      type: 'follow',
      entityType: 'user',
      entityId: username,
      message: `${displayName} joined Logiveil using your invite link! 🎉`,
    });
  }

  const created = await db.get(`SELECT * FROM users WHERE id = ?`, [id]);
  await createSession(res, id);
  res.status(201).json({ user: (await hydrateUsers([created], id))[0] });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const login = String(req.body.username || '').trim().replace(/^@/, '');
  const password = String(req.body.password || '');
  const user = await db.get(
    `SELECT * FROM users WHERE lower(username) = lower(?) OR (email != '' AND lower(email) = lower(?))`,
    [login, login]
  );
  if (!user || !verifyPassword(password, user.password_hash)) {
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  if (num(user.is_banned)) return res.status(403).json({ error: 'This account has been suspended.' });
  await createSession(res, user.id);
  res.json({ user: (await hydrateUsers([user], user.id))[0] });
}));

app.post('/api/auth/logout', wrap(async (req, res) => {
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE]) await db.run(`DELETE FROM sessions WHERE token = ?`, [cookies[SESSION_COOKIE]]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}));

app.patch(
  '/api/auth/profile',
  requireAuth,
  upload.fields([{ name: 'avatar', maxCount: 1 }, { name: 'banner', maxCount: 1 }]),
  wrap(async (req, res) => {
    const displayName = String(req.body.displayName ?? req.user.display_name).trim().slice(0, 48);
    const bio = String(req.body.bio ?? req.user.bio).trim().slice(0, 240);
    const location = String(req.body.location ?? req.user.location).trim().slice(0, 60);
    const website = String(req.body.website ?? req.user.website).trim().slice(0, 120);
    const avatarColor = /^#[0-9A-Fa-f]{6}$/.test(req.body.avatarColor || '')
      ? req.body.avatarColor
      : req.user.avatar_color;

    let avatarUrl = req.body.removeAvatar === '1' ? null : req.user.avatar_url;
    if (req.files?.avatar?.[0]) {
      const saved = await saveUploadedFile(req.files.avatar[0]);
      avatarUrl = saved.url;
    }
    let bannerUrl = req.body.removeBanner === '1' ? null : req.user.banner_url;
    if (req.files?.banner?.[0]) {
      const saved = await saveUploadedFile(req.files.banner[0]);
      bannerUrl = saved.url;
    }

    await db.run(
      `UPDATE users SET display_name = ?, bio = ?, location = ?, website = ?, avatar_color = ?, avatar_url = ?, banner_url = ?
       WHERE id = ?`,
      [displayName || req.user.display_name, bio, location, website, avatarColor, avatarUrl, bannerUrl, req.user.id]
    );
    const updated = await db.get(`SELECT * FROM users WHERE id = ?`, [req.user.id]);
    res.json({ user: (await hydrateUsers([updated], req.user.id))[0] });
  })
);

app.post('/api/auth/password', requireAuth, wrap(async (req, res) => {
  const current = String(req.body.currentPassword || '');
  const next = String(req.body.newPassword || '');
  if (next.length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  const row = await db.get(`SELECT password_hash FROM users WHERE id = ?`, [req.user.id]);
  if (!verifyPassword(current, row.password_hash)) return res.status(401).json({ error: 'Current password is incorrect.' });
  await db.run(`UPDATE users SET password_hash = ? WHERE id = ?`, [hashPassword(next), req.user.id]);
  res.json({ ok: true });
}));

app.delete('/api/auth/account', requireAuth, wrap(async (req, res) => {
  const password = String(req.body.password || '');
  const row = await db.get(`SELECT password_hash FROM users WHERE id = ?`, [req.user.id]);
  if (!verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Password is incorrect. Account was not deleted.' });
  }
  await db.run(`DELETE FROM users WHERE id = ?`, [req.user.id]);
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}));

// -------------------- BADGES --------------------
app.get('/api/badges', requireAuth, wrap(async (req, res) => {
  const unreadNotifs = num((await db.get(`SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0`, [req.user.id]))?.cnt);
  const unreadMessages = num(
    (
      await db.get(
        `SELECT COUNT(*) as cnt FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
         WHERE m.sender_id != ? AND m.created_at > cm.last_read_at`,
        [req.user.id, req.user.id]
      )
    )?.cnt
  );
  res.json({ unreadNotifs, unreadMessages });
}));

// -------------------- USERS / FOLLOWS --------------------
app.get('/api/users', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const q = String(req.query.q || '').trim().replace(/^@/, '').toLowerCase();
  let sql = `SELECT * FROM users WHERE 1=1`;
  const params = [];
  if (q) {
    sql += ` AND (lower(username) LIKE ? OR lower(display_name) LIKE ? OR lower(bio) LIKE ?)`;
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  sql += ` ORDER BY created_at DESC LIMIT 60`;
  res.json({ users: await hydrateUsers(await db.all(sql, params), viewer?.id || null) });
}));

app.get('/api/users/:username', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const row = await db.get(`SELECT * FROM users WHERE lower(username) = lower(?) OR id = ?`, [req.params.username, req.params.username]);
  if (!row) return res.status(404).json({ error: 'User not found.' });
  res.json({ user: (await hydrateUsers([row], viewer?.id || null))[0] });
}));

app.post('/api/users/:id/follow', requireAuth, wrap(async (req, res) => {
  const target = await db.get(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`, [req.params.id, req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot follow yourself.' });
  const exists = await db.get(`SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?`, [req.user.id, target.id]);
  if (exists) {
    await db.run(`DELETE FROM follows WHERE follower_id = ? AND following_id = ?`, [req.user.id, target.id]);
  } else {
    await db.run(`INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)`, [req.user.id, target.id, Date.now()]);
    await createNotification({
      userId: target.id, actorId: req.user.id, type: 'follow', entityType: 'user',
      entityId: req.user.username, message: `${req.user.display_name} started following you`,
    });
  }
  res.json({ user: (await hydrateUsers([target], req.user.id))[0] });
}));

app.get('/api/users/:id/followers', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const rows = await db.all(`SELECT u.* FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.following_id = ? ORDER BY f.created_at DESC`, [req.params.id]);
  res.json({ users: await hydrateUsers(rows, viewer?.id || null) });
}));

app.get('/api/users/:id/following', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const rows = await db.all(`SELECT u.* FROM follows f JOIN users u ON u.id = f.following_id WHERE f.follower_id = ? ORDER BY f.created_at DESC`, [req.params.id]);
  res.json({ users: await hydrateUsers(rows, viewer?.id || null) });
}));

// -------------------- NOTIFICATIONS --------------------
app.get('/api/notifications', requireAuth, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT n.*, u.username as actor_username, u.display_name as actor_display_name, u.avatar_color as actor_avatar_color, u.avatar_url as actor_avatar_url
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
     WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 80`,
    [req.user.id]
  );
  res.json({
    notifications: rows.map((n) => ({
      id: n.id, type: n.type, entityType: n.entity_type, entityId: n.entity_id,
      message: n.message, isRead: Boolean(num(n.is_read)), createdAt: num(n.created_at),
      actor: n.actor_id
        ? { id: n.actor_id, username: n.actor_username, displayName: n.actor_display_name, avatarColor: n.actor_avatar_color, avatarUrl: n.actor_avatar_url || null }
        : null,
    })),
  });
}));

app.post('/api/notifications/read-all', requireAuth, wrap(async (req, res) => {
  await db.run(`UPDATE notifications SET is_read = 1 WHERE user_id = ?`, [req.user.id]);
  res.json({ ok: true });
}));

app.post('/api/notifications/:id/read', requireAuth, wrap(async (req, res) => {
  await db.run(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  res.json({ ok: true });
}));

// -------------------- COMMUNITIES --------------------
app.get('/api/communities', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const category = String(req.query.category || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  let sql = `SELECT * FROM communities WHERE 1=1`;
  const params = [];
  if (category && category !== 'All') { sql += ` AND category = ?`; params.push(category); }
  if (q) { sql += ` AND (lower(name) LIKE ? OR lower(tagline) LIKE ? OR lower(slug) LIKE ?)`; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ` ORDER BY created_at DESC`;
  res.json({ communities: await hydrateCommunities(await db.all(sql, params), viewer?.id || null) });
}));

app.get('/api/communities/:slug', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const row = await db.get(`SELECT * FROM communities WHERE slug = ? OR id = ?`, [req.params.slug, req.params.slug]);
  if (!row) return res.status(404).json({ error: 'Community not found.' });
  res.json({ community: (await hydrateCommunities([row], viewer?.id || null))[0] });
}));

app.post('/api/communities', requireAuth, upload.single('banner'), wrap(async (req, res) => {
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
  if (await db.get(`SELECT id FROM communities WHERE slug = ?`, [slug])) {
    return res.status(409).json({ error: `c/${slug} already exists. Try another name.` });
  }
  const id = generateId('c_');
  const now = Date.now();
  const bannerUrl = req.file ? (await saveUploadedFile(req.file)).url : null;
  await db.run(
    `INSERT INTO communities (id, slug, name, tagline, description, category, color, icon, banner_url, rules_json, creator_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, slug, name, tagline, description, category, color, icon, bannerUrl, JSON.stringify(rules), req.user.id, now]
  );
  await db.run(`INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, [id, req.user.id, now]);
  const created = await db.get(`SELECT * FROM communities WHERE id = ?`, [id]);
  res.status(201).json({ community: (await hydrateCommunities([created], req.user.id))[0] });
}));

app.post('/api/communities/:id/join', requireAuth, wrap(async (req, res) => {
  const comm = await db.get(`SELECT * FROM communities WHERE id = ? OR slug = ?`, [req.params.id, req.params.id]);
  if (!comm) return res.status(404).json({ error: 'Community not found.' });
  const existing = await db.get(`SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ?`, [comm.id, req.user.id]);
  if (existing) await db.run(`DELETE FROM community_members WHERE community_id = ? AND user_id = ?`, [comm.id, req.user.id]);
  else await db.run(`INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?)`, [comm.id, req.user.id, Date.now()]);
  res.json({ community: (await hydrateCommunities([comm], req.user.id))[0] });
}));

// -------------------- POSTS --------------------
app.get('/api/posts', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const { feed = 'for-you', tone = 'all', community = '', q = '', author = '', tag = '', likedBy = '', mediaOnly = '' } = req.query;
  let sql = `${BASE_POST_SELECT} WHERE 1=1`;
  const params = [];

  if (tone === 'audio-only') sql += ` AND (p.tone = 'audio' OR EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id AND m.kind = 'audio'))`;
  else if (tone === 'video-only') sql += ` AND (p.tone = 'video' OR EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id AND m.kind = 'video'))`;
  else if (tone && tone !== 'all') { sql += ` AND p.tone = ?`; params.push(String(tone)); }
  if (mediaOnly === '1') sql += ` AND EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id)`;
  if (community) { sql += ` AND (c.slug = ? OR c.id = ?)`; params.push(String(community), String(community)); }
  if (author) { sql += ` AND (u.id = ? OR lower(u.username) = lower(?))`; params.push(String(author), String(author)); }
  if (likedBy) { sql += ` AND EXISTS (SELECT 1 FROM post_reactions r WHERE r.post_id = p.id AND r.user_id = ?)`; params.push(String(likedBy)); }
  if (tag) { sql += ` AND EXISTS (SELECT 1 FROM post_hashtags h WHERE h.post_id = p.id AND h.tag = ?)`; params.push(String(tag).toLowerCase().replace(/^#/, '')); }

  if (feed === 'following') {
    if (!viewer) return res.json({ posts: [] });
    sql += ` AND (p.author_id = ? OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id = ? AND f.following_id = p.author_id) OR (p.community_id IS NOT NULL AND EXISTS (SELECT 1 FROM community_members cm WHERE cm.community_id = p.community_id AND cm.user_id = ?)))`;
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
  res.json({ posts: await hydratePosts(await db.all(sql, params), viewer?.id || null) });
}));

app.get('/api/posts/:id', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const row = await db.get(`${BASE_POST_SELECT} WHERE p.id = ?`, [req.params.id]);
  if (!row) return res.status(404).json({ error: 'Post not found.' });
  res.json({ post: (await hydratePosts([row], viewer?.id || null))[0] });
}));

app.post(
  '/api/posts',
  requireAuth,
  upload.fields([{ name: 'images', maxCount: 4 }, { name: 'audio', maxCount: 1 }, { name: 'video', maxCount: 1 }]),
  wrap(async (req, res) => {
    const communityIdRaw = String(req.body.communityId || '').trim();
    const comm = communityIdRaw
      ? await db.get(`SELECT * FROM communities WHERE id = ? OR slug = ?`, [communityIdRaw, communityIdRaw])
      : null;

    const allowedTones = ['thought', 'story', 'critical', 'funny', 'question', 'audio', 'video'];
    const tone = allowedTones.includes(req.body.tone) ? req.body.tone : 'thought';
    const title = String(req.body.title || '').trim().slice(0, 140);
    const body = String(req.body.body || '').trim().slice(0, 5000);
    const spoilerNote = String(req.body.spoilerNote || '').trim().slice(0, 120);
    const quotePostId = req.body.quotePostId ? String(req.body.quotePostId).trim() : null;
    const quoted = quotePostId ? await db.get(`SELECT id, author_id FROM posts WHERE id = ?`, [quotePostId]) : null;

    const imageFiles = req.files?.images || [];
    const audioFiles = req.files?.audio || [];
    const videoFiles = req.files?.video || [];
    if (!body && !title && imageFiles.length === 0 && audioFiles.length === 0 && videoFiles.length === 0 && !quoted) {
      return res.status(400).json({ error: 'Write something or attach a photo, video, or audio note before posting.' });
    }

    const postId = generateId('p_');
    const now = Date.now();
    await db.run(
      `INSERT INTO posts (id, author_id, community_id, tone, title, body, spoiler_note, quote_post_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [postId, req.user.id, comm ? comm.id : null, tone, title, body || (quoted ? 'Shared this post.' : ''), spoilerNote, quoted ? quoted.id : null, now]
    );
    if (comm) {
      await db.run(`INSERT INTO community_members (community_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`, [comm.id, req.user.id, now]);
    }
    for (const tag of extractHashtags(`${title} ${body}`)) {
      await db.run(`INSERT INTO post_hashtags (post_id, tag) VALUES (?, ?) ON CONFLICT DO NOTHING`, [postId, tag]);
    }

    let sort = 0;
    for (const img of imageFiles) {
      const saved = await saveUploadedFile(img);
      await db.run(
        `INSERT INTO post_media (id, post_id, kind, url, filename, mime_type, duration_sec, waveform_json, sort_order)
         VALUES (?, ?, 'image', ?, ?, ?, 0, '[]', ?)`,
        [generateId('m_'), postId, saved.url, img.originalname || saved.filename, img.mimetype, sort++]
      );
    }
    if (audioFiles.length > 0) {
      const audio = audioFiles[0];
      const saved = await saveUploadedFile(audio);
      await db.run(
        `INSERT INTO post_media (id, post_id, kind, url, filename, mime_type, duration_sec, waveform_json, sort_order)
         VALUES (?, ?, 'audio', ?, ?, ?, ?, ?, ?)`,
        [generateId('m_'), postId, saved.url, audio.originalname || 'voice-note', audio.mimetype, Number(req.body.audioDuration) || 0, parseWaveform(req.body.audioWaveform, 48), sort++]
      );
    }
    if (videoFiles.length > 0) {
      const vid = videoFiles[0];
      const saved = await saveUploadedFile(vid);
      await db.run(
        `INSERT INTO post_media (id, post_id, kind, url, filename, mime_type, duration_sec, waveform_json, sort_order)
         VALUES (?, ?, 'video', ?, ?, ?, ?, '[]', ?)`,
        [generateId('m_'), postId, saved.url, vid.originalname || 'video.mp4', vid.mimetype, Number(req.body.videoDuration) || 0, sort++]
      );
    }

    if (req.body.pollOptions) {
      try {
        const opts = JSON.parse(req.body.pollOptions);
        if (Array.isArray(opts)) {
          const clean = opts.map((o) => String(o).trim().slice(0, 90)).filter(Boolean).slice(0, 4);
          if (clean.length >= 2) {
            for (let i = 0; i < clean.length; i++) {
              await db.run(`INSERT INTO poll_options (id, post_id, label, sort_order) VALUES (?, ?, ?, ?)`, [generateId('po_'), postId, clean[i], i]);
            }
          }
        }
      } catch {}
    }

    if (quoted) {
      await createNotification({
        userId: quoted.author_id, actorId: req.user.id, type: 'quote',
        entityType: 'post', entityId: postId, message: `${req.user.display_name} quoted your post`,
      });
    }
    await handleMentions(`${title} ${body}`, req.user, 'post', postId, 'a post');
    const row = await db.get(`${BASE_POST_SELECT} WHERE p.id = ?`, [postId]);
    res.status(201).json({ post: (await hydratePosts([row], req.user.id))[0] });
  })
);

app.patch('/api/posts/:id', requireAuth, wrap(async (req, res) => {
  const post = await db.get(`SELECT * FROM posts WHERE id = ?`, [req.params.id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  if (post.author_id !== req.user.id) return res.status(403).json({ error: 'You can only edit your own posts.' });
  const title = String(req.body.title ?? post.title).trim().slice(0, 140);
  const body = String(req.body.body ?? post.body).trim().slice(0, 5000);
  await db.run(`UPDATE posts SET title = ?, body = ?, edited_at = ? WHERE id = ?`, [title, body, Date.now(), post.id]);
  await db.run(`DELETE FROM post_hashtags WHERE post_id = ?`, [post.id]);
  for (const tag of extractHashtags(`${title} ${body}`)) {
    await db.run(`INSERT INTO post_hashtags (post_id, tag) VALUES (?, ?) ON CONFLICT DO NOTHING`, [post.id, tag]);
  }
  const row = await db.get(`${BASE_POST_SELECT} WHERE p.id = ?`, [post.id]);
  res.json({ post: (await hydratePosts([row], req.user.id))[0] });
}));

app.delete('/api/posts/:id', requireAuth, wrap(async (req, res) => {
  const post = await db.get(`SELECT * FROM posts WHERE id = ?`, [req.params.id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const isStaff = req.user.role === 'owner' || req.user.role === 'moderator';
  if (post.author_id !== req.user.id && !isStaff) return res.status(403).json({ error: 'You can only delete your own posts.' });
  const media = await db.all(`SELECT url FROM post_media WHERE post_id = ?`, [post.id]);
  for (const m of media) await deleteUploadedUrl(m.url);
  await db.run(`DELETE FROM posts WHERE id = ?`, [post.id]);
  res.json({ ok: true });
}));

app.post('/api/posts/:id/react', requireAuth, wrap(async (req, res) => {
  const allowed = ['heart', 'haha', 'insightful', 'spicy', 'thinking'];
  const reaction = String(req.body.reaction || '');
  if (!allowed.includes(reaction)) return res.status(400).json({ error: 'Invalid reaction.' });
  const post = await db.get(`SELECT id, author_id FROM posts WHERE id = ?`, [req.params.id]);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const has = await db.get(`SELECT 1 FROM post_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?`, [req.params.id, req.user.id, reaction]);
  if (has) {
    await db.run(`DELETE FROM post_reactions WHERE post_id = ? AND user_id = ? AND reaction = ?`, [req.params.id, req.user.id, reaction]);
  } else {
    await db.run(`INSERT INTO post_reactions (post_id, user_id, reaction, created_at) VALUES (?, ?, ?, ?)`, [req.params.id, req.user.id, reaction, Date.now()]);
    const emojiMap = { heart: '❤️', haha: '😂', insightful: '💡', spicy: '🔥', thinking: '🤔' };
    await createNotification({
      userId: post.author_id, actorId: req.user.id, type: 'react',
      entityType: 'post', entityId: post.id, message: `${req.user.display_name} reacted ${emojiMap[reaction]} to your post`,
    });
  }
  const row = await db.get(`${BASE_POST_SELECT} WHERE p.id = ?`, [req.params.id]);
  res.json({ post: (await hydratePosts([row], req.user.id))[0] });
}));

app.post('/api/posts/:id/bookmark', requireAuth, wrap(async (req, res) => {
  if (!(await db.get(`SELECT 1 FROM posts WHERE id = ?`, [req.params.id]))) return res.status(404).json({ error: 'Post not found.' });
  const has = await db.get(`SELECT 1 FROM bookmarks WHERE post_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  if (has) await db.run(`DELETE FROM bookmarks WHERE post_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  else await db.run(`INSERT INTO bookmarks (post_id, user_id, created_at) VALUES (?, ?, ?)`, [req.params.id, req.user.id, Date.now()]);
  res.json({ bookmarked: !has });
}));

app.post('/api/posts/:id/vote', requireAuth, wrap(async (req, res) => {
  const optionId = String(req.body.optionId || '');
  if (!(await db.get(`SELECT 1 FROM poll_options WHERE id = ? AND post_id = ?`, [optionId, req.params.id]))) {
    return res.status(400).json({ error: 'Invalid poll option.' });
  }
  await db.run(
    `INSERT INTO poll_votes (post_id, option_id, user_id, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(post_id, user_id) DO UPDATE SET option_id = excluded.option_id, created_at = excluded.created_at`,
    [req.params.id, optionId, req.user.id, Date.now()]
  );
  const row = await db.get(`${BASE_POST_SELECT} WHERE p.id = ?`, [req.params.id]);
  res.json({ post: (await hydratePosts([row], req.user.id))[0] });
}));

// -------------------- COMMENTS --------------------
app.get('/api/posts/:id/comments', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const rows = await db.all(
    `SELECT cm.*,
       u.username as author_username, u.display_name as author_display_name, u.avatar_color as author_avatar_color, u.avatar_url as author_avatar_url,
       (SELECT COUNT(*) FROM comment_likes cl WHERE cl.comment_id = cm.id) as likes_count,
       EXISTS(SELECT 1 FROM comment_likes cl WHERE cl.comment_id = cm.id AND cl.user_id = ?) as liked
     FROM comments cm JOIN users u ON u.id = cm.author_id
     WHERE cm.post_id = ? ORDER BY cm.created_at ASC`,
    [viewer ? viewer.id : '', req.params.id]
  );
  res.json({
    comments: rows.map((c) => {
      let wf = [];
      try { wf = JSON.parse(c.audio_waveform_json || '[]'); } catch {}
      return {
        id: c.id, postId: c.post_id, parentId: c.parent_id || null, body: c.body, toneTag: c.tone_tag || '',
        imageUrl: c.image_url || null, audioUrl: c.audio_url || null, audioDuration: num(c.audio_duration),
        audioWaveform: wf, likesCount: num(c.likes_count), liked: Boolean(num(c.liked) || c.liked === true), createdAt: num(c.created_at),
        author: { id: c.author_id, username: c.author_username, displayName: c.author_display_name, avatarColor: c.author_avatar_color, avatarUrl: c.author_avatar_url || null },
      };
    }),
  });
}));

app.post(
  '/api/posts/:id/comments',
  requireAuth,
  upload.fields([{ name: 'image', maxCount: 1 }, { name: 'audio', maxCount: 1 }]),
  wrap(async (req, res) => {
    const post = await db.get(`SELECT id, author_id FROM posts WHERE id = ?`, [req.params.id]);
    if (!post) return res.status(404).json({ error: 'Post not found.' });
    const body = String(req.body.body || '').trim().slice(0, 2000);
    const parentId = req.body.parentId ? String(req.body.parentId).trim() : null;
    const toneTag = ['Counter', 'Add-on', 'Joke', 'Support'].includes(req.body.toneTag) ? req.body.toneTag : '';
    const imageFile = req.files?.image?.[0];
    const audioFile = req.files?.audio?.[0];
    if (!body && !imageFile && !audioFile) return res.status(400).json({ error: 'Write a reply or attach media.' });

    let parent = null;
    if (parentId) {
      parent = await db.get(`SELECT id, author_id FROM comments WHERE id = ? AND post_id = ?`, [parentId, post.id]);
      if (!parent) return res.status(400).json({ error: 'Parent comment not found.' });
    }
    const id = generateId('cm_');
    const now = Date.now();
    const imageUrl = imageFile ? (await saveUploadedFile(imageFile)).url : null;
    const audioUrl = audioFile ? (await saveUploadedFile(audioFile)).url : null;
    const wfJson = audioFile ? parseWaveform(req.body.audioWaveform, 36) : '[]';
    const finalBody = body || (audioFile ? 'Dropped a voice reply.' : '');

    await db.run(
      `INSERT INTO comments (id, post_id, author_id, parent_id, body, tone_tag, image_url, audio_url, audio_duration, audio_waveform_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, post.id, req.user.id, parentId, finalBody, toneTag, imageUrl, audioUrl, Number(req.body.audioDuration) || 0, wfJson, now]
    );
    if (parent) {
      await createNotification({ userId: parent.author_id, actorId: req.user.id, type: 'reply', entityType: 'post', entityId: post.id, message: `${req.user.display_name} replied to your comment` });
    } else {
      await createNotification({ userId: post.author_id, actorId: req.user.id, type: 'comment', entityType: 'post', entityId: post.id, message: `${req.user.display_name} commented on your post` });
    }
    await handleMentions(finalBody, req.user, 'post', post.id, 'a comment');
    res.status(201).json({
      comment: {
        id, postId: post.id, parentId, body: finalBody, toneTag, imageUrl, audioUrl,
        audioDuration: Number(req.body.audioDuration) || 0, audioWaveform: JSON.parse(wfJson),
        likesCount: 0, liked: false, createdAt: now, author: sanitizeUser(req.user),
      },
    });
  })
);

app.post('/api/comments/:id/like', requireAuth, wrap(async (req, res) => {
  if (!(await db.get(`SELECT id FROM comments WHERE id = ?`, [req.params.id]))) return res.status(404).json({ error: 'Comment not found.' });
  const has = await db.get(`SELECT 1 FROM comment_likes WHERE comment_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  if (has) await db.run(`DELETE FROM comment_likes WHERE comment_id = ? AND user_id = ?`, [req.params.id, req.user.id]);
  else await db.run(`INSERT INTO comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)`, [req.params.id, req.user.id, Date.now()]);
  const cnt = num((await db.get(`SELECT COUNT(*) as cnt FROM comment_likes WHERE comment_id = ?`, [req.params.id]))?.cnt);
  res.json({ liked: !has, likesCount: cnt });
}));

app.delete('/api/comments/:id', requireAuth, wrap(async (req, res) => {
  const c = await db.get(`SELECT * FROM comments WHERE id = ?`, [req.params.id]);
  if (!c) return res.status(404).json({ error: 'Comment not found.' });
  if (c.author_id !== req.user.id && req.user.role !== 'owner' && req.user.role !== 'moderator') {
    return res.status(403).json({ error: 'You can only delete your own comments.' });
  }
  await db.run(`DELETE FROM comments WHERE id = ?`, [c.id]);
  res.json({ ok: true });
}));

// -------------------- GROUPS & MESSAGES --------------------
app.get('/api/groups', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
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
  } else sql += ` AND is_public = 1`;
  if (q) { sql += ` AND (lower(name) LIKE ? OR lower(description) LIKE ?)`; params.push(`%${q}%`, `%${q}%`); }
  sql += ` ORDER BY created_at DESC`;
  res.json({ groups: await hydrateConversations(await db.all(sql, params), viewer?.id || null) });
}));

app.post('/api/groups', requireAuth, wrap(async (req, res) => {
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
  await db.run(
    `INSERT INTO conversations (id, kind, name, description, icon, color, is_public, invite_code, owner_id, created_at)
     VALUES (?, 'group', ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, description, icon, color, isPublic, inviteCode, req.user.id, now]
  );
  await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'owner', ?, ?) ON CONFLICT DO NOTHING`, [id, req.user.id, now, now]);
  for (const uid of memberIds) {
    if (uid !== req.user.id && (await db.get(`SELECT 1 FROM users WHERE id = ?`, [uid]))) {
      await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?) ON CONFLICT DO NOTHING`, [id, uid, now]);
      await createNotification({ userId: uid, actorId: req.user.id, type: 'group_join', entityType: 'conversation', entityId: id, message: `${req.user.display_name} added you to group "${name}"` });
    }
  }
  const created = await db.get(`SELECT * FROM conversations WHERE id = ?`, [id]);
  res.status(201).json({ group: (await hydrateConversations([created], req.user.id))[0] });
}));

app.post('/api/groups/join-code', requireAuth, wrap(async (req, res) => {
  const code = String(req.body.code || '').trim().toUpperCase();
  if (!code) return res.status(400).json({ error: 'Enter an invite code.' });
  const group = await db.get(`SELECT * FROM conversations WHERE kind = 'group' AND upper(invite_code) = ?`, [code]);
  if (!group) return res.status(404).json({ error: 'No group found with that invite code.' });
  if (!(await db.get(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [group.id, req.user.id]))) {
    await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`, [group.id, req.user.id, Date.now()]);
    await createNotification({ userId: group.owner_id, actorId: req.user.id, type: 'group_join', entityType: 'conversation', entityId: group.id, message: `${req.user.display_name} joined your group "${group.name}"` });
  }
  res.json({ group: (await hydrateConversations([group], req.user.id))[0] });
}));

app.post('/api/groups/:id/join', requireAuth, wrap(async (req, res) => {
  const group = await db.get(`SELECT * FROM conversations WHERE id = ? AND kind = 'group'`, [req.params.id]);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  const exists = await db.get(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [group.id, req.user.id]);
  if (exists) {
    if (group.owner_id === req.user.id) return res.status(400).json({ error: 'Owners cannot leave their own group — delete it instead.' });
    await db.run(`DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [group.id, req.user.id]);
  } else {
    if (!num(group.is_public)) return res.status(403).json({ error: 'This group is private. Use an invite code to join.' });
    await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`, [group.id, req.user.id, Date.now()]);
    await createNotification({ userId: group.owner_id, actorId: req.user.id, type: 'group_join', entityType: 'conversation', entityId: group.id, message: `${req.user.display_name} joined "${group.name}"` });
  }
  res.json({ group: (await hydrateConversations([group], req.user.id))[0] });
}));

app.delete('/api/groups/:id', requireAuth, wrap(async (req, res) => {
  const group = await db.get(`SELECT * FROM conversations WHERE id = ? AND kind = 'group'`, [req.params.id]);
  if (!group) return res.status(404).json({ error: 'Group not found.' });
  if (group.owner_id !== req.user.id && req.user.role !== 'owner') return res.status(403).json({ error: 'Only the group owner can delete this group.' });
  await db.run(`DELETE FROM conversations WHERE id = ?`, [group.id]);
  res.json({ ok: true });
}));

app.get('/api/conversations', requireAuth, wrap(async (req, res) => {
  const rows = await db.all(
    `SELECT c.* FROM conversations c
     JOIN conversation_members cm ON cm.conversation_id = c.id
     WHERE cm.user_id = ?
     ORDER BY COALESCE((SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id), c.created_at) DESC`,
    [req.user.id]
  );
  res.json({ conversations: await hydrateConversations(rows, req.user.id) });
}));

app.post('/api/conversations/dm', requireAuth, wrap(async (req, res) => {
  const targetId = String(req.body.userId || '').trim();
  const target = await db.get(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`, [targetId, targetId]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot message yourself.' });
  if (await db.get(`SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`, [req.user.id, target.id, target.id, req.user.id])) {
    return res.status(403).json({ error: 'Messaging is unavailable between blocked users.' });
  }
  const existing = await db.get(
    `SELECT c.* FROM conversations c
     JOIN conversation_members m1 ON m1.conversation_id = c.id AND m1.user_id = ?
     JOIN conversation_members m2 ON m2.conversation_id = c.id AND m2.user_id = ?
     WHERE c.kind = 'dm' LIMIT 1`,
    [req.user.id, target.id]
  );
  if (existing) return res.json({ conversation: (await hydrateConversations([existing], req.user.id))[0] });
  const id = generateId('dm_');
  const now = Date.now();
  await db.run(`INSERT INTO conversations (id, kind, name, created_at) VALUES (?, 'dm', '', ?)`, [id, now]);
  await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', ?, ?)`, [id, req.user.id, now, now]);
  await db.run(`INSERT INTO conversation_members (conversation_id, user_id, role, last_read_at, joined_at) VALUES (?, ?, 'member', 0, ?)`, [id, target.id, now]);
  const created = await db.get(`SELECT * FROM conversations WHERE id = ?`, [id]);
  res.status(201).json({ conversation: (await hydrateConversations([created], req.user.id))[0] });
}));

app.get('/api/conversations/:id/messages', requireAuth, wrap(async (req, res) => {
  if (!(await db.get(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [req.params.id, req.user.id]))) {
    return res.status(403).json({ error: 'Join this conversation to view messages.' });
  }
  const rows = await db.all(
    `SELECT m.*,
       u.username as sender_username, u.display_name as sender_display_name, u.avatar_color as sender_avatar_color, u.avatar_url as sender_avatar_url,
       rm.body as reply_body, ru.display_name as reply_sender_name
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     LEFT JOIN messages rm ON rm.id = m.reply_to_id
     LEFT JOIN users ru ON ru.id = rm.sender_id
     WHERE m.conversation_id = ? ORDER BY m.created_at ASC LIMIT 200`,
    [req.params.id]
  );
  await db.run(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`, [Date.now(), req.params.id, req.user.id]);
  res.json({
    messages: rows.map((m) => {
      let wf = [];
      try { wf = JSON.parse(m.audio_waveform_json || '[]'); } catch {}
      return {
        id: m.id, conversationId: m.conversation_id, body: m.body || '',
        imageUrl: m.image_url || null, audioUrl: m.audio_url || null,
        audioDuration: num(m.audio_duration), audioWaveform: wf, createdAt: num(m.created_at),
        replyTo: m.reply_to_id ? { id: m.reply_to_id, body: m.reply_body || 'Media message', senderName: m.reply_sender_name || 'Someone' } : null,
        sender: { id: m.sender_id, username: m.sender_username, displayName: m.sender_display_name, avatarColor: m.sender_avatar_color, avatarUrl: m.sender_avatar_url || null },
      };
    }),
  });
}));

app.post(
  '/api/conversations/:id/messages',
  requireAuth,
  upload.fields([{ name: 'image', maxCount: 1 }, { name: 'audio', maxCount: 1 }]),
  wrap(async (req, res) => {
    if (!(await db.get(`SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?`, [req.params.id, req.user.id]))) {
      return res.status(403).json({ error: 'You are not a member of this conversation.' });
    }
    const body = String(req.body.body || '').trim().slice(0, 2000);
    const replyToId = req.body.replyToId ? String(req.body.replyToId).trim() : null;
    const imageFile = req.files?.image?.[0];
    const audioFile = req.files?.audio?.[0];
    if (!body && !imageFile && !audioFile) return res.status(400).json({ error: 'Write a message or attach media.' });
    const id = generateId('msg_');
    const now = Date.now();
    const imageUrl = imageFile ? (await saveUploadedFile(imageFile)).url : null;
    const audioUrl = audioFile ? (await saveUploadedFile(audioFile)).url : null;
    const wfJson = audioFile ? parseWaveform(req.body.audioWaveform, 32) : '[]';
    const dur = Number(req.body.audioDuration) || 0;
    await db.run(
      `INSERT INTO messages (id, conversation_id, sender_id, body, image_url, audio_url, audio_duration, audio_waveform_json, reply_to_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, req.params.id, req.user.id, body, imageUrl, audioUrl, dur, wfJson, replyToId, now]
    );
    await db.run(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`, [now, req.params.id, req.user.id]);
    let replyTo = null;
    if (replyToId) {
      const rm = await db.get(`SELECT m.id, m.body, u.display_name FROM messages m JOIN users u ON u.id = m.sender_id WHERE m.id = ?`, [replyToId]);
      if (rm) replyTo = { id: rm.id, body: rm.body || 'Media message', senderName: rm.display_name };
    }
    res.status(201).json({
      message: {
        id, conversationId: req.params.id, body, imageUrl, audioUrl,
        audioDuration: dur, audioWaveform: JSON.parse(wfJson), createdAt: now, replyTo, sender: sanitizeUser(req.user),
      },
    });
  })
);

app.post('/api/conversations/:id/read', requireAuth, wrap(async (req, res) => {
  await db.run(`UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?`, [Date.now(), req.params.id, req.user.id]);
  res.json({ ok: true });
}));

app.delete('/api/messages/:id', requireAuth, wrap(async (req, res) => {
  const m = await db.get(`SELECT * FROM messages WHERE id = ?`, [req.params.id]);
  if (!m) return res.status(404).json({ error: 'Message not found.' });
  if (m.sender_id !== req.user.id) return res.status(403).json({ error: 'You can only delete your own messages.' });
  await db.run(`DELETE FROM messages WHERE id = ?`, [m.id]);
  res.json({ ok: true });
}));

// -------------------- BLOCKS, REPORTS & SAFETY --------------------
app.post('/api/users/:id/block', requireAuth, wrap(async (req, res) => {
  const target = await db.get(`SELECT * FROM users WHERE id = ? OR lower(username) = lower(?)`, [req.params.id, req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot block yourself.' });
  const exists = await db.get(`SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?`, [req.user.id, target.id]);
  if (exists) {
    await db.run(`DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?`, [req.user.id, target.id]);
  } else {
    await db.run(`INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`, [req.user.id, target.id, Date.now()]);
    await db.run(`DELETE FROM follows WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`, [req.user.id, target.id, target.id, req.user.id]);
  }
  res.json({ blocked: !exists, user: (await hydrateUsers([target], req.user.id))[0] });
}));

app.get('/api/blocks', requireAuth, wrap(async (req, res) => {
  const rows = await db.all(`SELECT u.* FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`, [req.user.id]);
  res.json({ users: await hydrateUsers(rows, req.user.id) });
}));

app.post('/api/reports', requireAuth, wrap(async (req, res) => {
  const targetType = ['post', 'user', 'comment'].includes(req.body.targetType) ? req.body.targetType : 'post';
  const targetId = String(req.body.targetId || '').trim();
  const reason = String(req.body.reason || 'Inappropriate content').trim().slice(0, 80);
  const details = String(req.body.details || '').trim().slice(0, 500);
  if (!targetId) return res.status(400).json({ error: 'Missing report target.' });
  const id = generateId('rep_');
  await db.run(`INSERT INTO reports (id, reporter_id, target_type, target_id, reason, details, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'open', ?)`, [id, req.user.id, targetType, targetId, reason, details, Date.now()]);
  const staff = await db.all(`SELECT id FROM users WHERE role IN ('owner', 'moderator')`);
  for (const s of staff) {
    await createNotification({ userId: s.id, actorId: req.user.id, type: 'report', entityType: 'admin', entityId: id, message: `New ${targetType} report: ${reason}` });
  }
  res.status(201).json({ ok: true, id });
}));

// -------------------- SETTINGS & SEO --------------------
app.get('/api/settings', wrap(async (_req, res) => {
  const rows = await db.all(`SELECT key, value FROM site_settings`);
  res.json({ settings: Object.fromEntries(rows.map((r) => [r.key, r.value])) });
}));

app.get('/sitemap.xml', wrap(async (req, res) => {
  const origin = process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/$/, '') : `${req.protocol}://${req.get('host')}`;
  const comms = await db.all(`SELECT slug, created_at FROM communities ORDER BY created_at DESC LIMIT 200`);
  const posts = await db.all(`SELECT id, created_at FROM posts ORDER BY created_at DESC LIMIT 500`);
  const urls = [
    `<url><loc>${origin}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`,
    ...comms.map((c) => `<url><loc>${origin}/?community=${encodeURIComponent(c.slug)}</loc><lastmod>${new Date(num(c.created_at)).toISOString()}</lastmod><priority>0.8</priority></url>`),
    ...posts.map((p) => `<url><loc>${origin}/?post=${encodeURIComponent(p.id)}</loc><lastmod>${new Date(num(p.created_at)).toISOString()}</lastmod><priority>0.7</priority></url>`),
  ];
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>`);
}));

// -------------------- OWNER / MODERATOR CONSOLE --------------------
app.get('/api/admin/overview', requireStaff, wrap(async (_req, res) => {
  const stats = {
    users: num((await db.get(`SELECT COUNT(*) as cnt FROM users`))?.cnt),
    posts: num((await db.get(`SELECT COUNT(*) as cnt FROM posts`))?.cnt),
    communities: num((await db.get(`SELECT COUNT(*) as cnt FROM communities`))?.cnt),
    groups: num((await db.get(`SELECT COUNT(*) as cnt FROM conversations WHERE kind = 'group'`))?.cnt),
    messages: num((await db.get(`SELECT COUNT(*) as cnt FROM messages`))?.cnt),
    openReports: num((await db.get(`SELECT COUNT(*) as cnt FROM reports WHERE status = 'open'`))?.cnt),
  };
  const announcement = (await db.get(`SELECT value FROM site_settings WHERE key = 'announcement'`))?.value || '';
  const dailyPrompt = (await db.get(`SELECT value FROM site_settings WHERE key = 'daily_prompt'`))?.value || '';
  res.json({ stats, announcement, dailyPrompt });
}));

app.get('/api/admin/users', requireStaff, wrap(async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let sql = `SELECT * FROM users`;
  const params = [];
  if (q) { sql += ` WHERE lower(username) LIKE ? OR lower(display_name) LIKE ? OR lower(email) LIKE ?`; params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  sql += ` ORDER BY created_at ASC LIMIT 200`;
  res.json({ users: await hydrateUsers(await db.all(sql, params), req.user.id) });
}));

app.post('/api/admin/users/:id/ban', requireStaff, wrap(async (req, res) => {
  const target = await db.get(`SELECT * FROM users WHERE id = ?`, [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'owner') return res.status(403).json({ error: 'The owner account cannot be suspended.' });
  const next = num(target.is_banned) ? 0 : 1;
  await db.run(`UPDATE users SET is_banned = ? WHERE id = ?`, [next, target.id]);
  if (next === 1) await db.run(`DELETE FROM sessions WHERE user_id = ?`, [target.id]);
  res.json({ user: (await hydrateUsers([await db.get(`SELECT * FROM users WHERE id = ?`, [target.id])], req.user.id))[0] });
}));

app.post('/api/admin/users/:id/role', requireOwner, wrap(async (req, res) => {
  const target = await db.get(`SELECT * FROM users WHERE id = ?`, [req.params.id]);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.role === 'owner') return res.status(400).json({ error: 'Owner role cannot be changed.' });
  const role = req.body.role === 'moderator' ? 'moderator' : 'user';
  await db.run(`UPDATE users SET role = ? WHERE id = ?`, [role, target.id]);
  res.json({ user: (await hydrateUsers([await db.get(`SELECT * FROM users WHERE id = ?`, [target.id])], req.user.id))[0] });
}));

app.get('/api/admin/reports', requireStaff, wrap(async (_req, res) => {
  const rows = await db.all(
    `SELECT r.*, u.username as reporter_username, u.display_name as reporter_display_name
     FROM reports r JOIN users u ON u.id = r.reporter_id
     ORDER BY (CASE r.status WHEN 'open' THEN 0 ELSE 1 END), r.created_at DESC LIMIT 100`
  );
  const reports = [];
  for (const r of rows) {
    let preview = '';
    if (r.target_type === 'post') {
      const p = await db.get(`SELECT title, body FROM posts WHERE id = ?`, [r.target_id]);
      preview = p ? (p.title || p.body).slice(0, 140) : '[Deleted post]';
    } else if (r.target_type === 'user') {
      const tu = await db.get(`SELECT username, display_name FROM users WHERE id = ?`, [r.target_id]);
      preview = tu ? `${tu.display_name} (@${tu.username})` : '[Deleted user]';
    } else if (r.target_type === 'comment') {
      const cm = await db.get(`SELECT body FROM comments WHERE id = ?`, [r.target_id]);
      preview = cm ? cm.body.slice(0, 140) : '[Deleted comment]';
    }
    reports.push({
      id: r.id, targetType: r.target_type, targetId: r.target_id, reason: r.reason,
      details: r.details, status: r.status, preview, createdAt: num(r.created_at),
      reporter: { username: r.reporter_username, displayName: r.reporter_display_name },
    });
  }
  res.json({ reports });
}));

app.patch('/api/admin/reports/:id', requireStaff, wrap(async (req, res) => {
  const status = ['resolved', 'dismissed', 'open'].includes(req.body.status) ? req.body.status : 'resolved';
  await db.run(`UPDATE reports SET status = ?, reviewed_by = ? WHERE id = ?`, [status, req.user.id, req.params.id]);
  if (req.body.deleteTarget) {
    const rep = await db.get(`SELECT target_type, target_id FROM reports WHERE id = ?`, [req.params.id]);
    if (rep?.target_type === 'post') await db.run(`DELETE FROM posts WHERE id = ?`, [rep.target_id]);
    if (rep?.target_type === 'comment') await db.run(`DELETE FROM comments WHERE id = ?`, [rep.target_id]);
  }
  res.json({ ok: true });
}));

app.patch('/api/admin/settings', requireOwner, wrap(async (req, res) => {
  const out = {};
  if (req.body.announcement !== undefined) {
    const announcement = String(req.body.announcement ?? '').trim().slice(0, 280);
    await db.run(
      `INSERT INTO site_settings (key, value) VALUES ('announcement', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [announcement]
    );
    out.announcement = announcement;
  }
  if (req.body.dailyPrompt !== undefined) {
    const dailyPrompt = String(req.body.dailyPrompt ?? '').trim().slice(0, 220);
    await db.run(
      `INSERT INTO site_settings (key, value) VALUES ('daily_prompt', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      [dailyPrompt]
    );
    out.dailyPrompt = dailyPrompt;
  }
  res.json(out);
}));

// -------------------- 24-HOUR STORIES --------------------
app.get('/api/stories', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const now = Date.now();
  const rows = await db.all(
    `SELECT s.*,
       u.username as author_username, u.display_name as author_display_name, u.avatar_color as author_avatar_color, u.avatar_url as author_avatar_url, u.role as author_role,
       (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) as view_count
     FROM stories s
     JOIN users u ON u.id = s.author_id
     WHERE s.expires_at > ? AND u.is_banned = 0
     ${viewer ? 'AND NOT EXISTS (SELECT 1 FROM blocks bl WHERE bl.blocker_id = ? AND bl.blocked_id = s.author_id)' : ''}
     ORDER BY s.created_at ASC`,
    viewer ? [now, viewer.id] : [now]
  );

  const viewedSet = new Set();
  if (viewer && rows.length) {
    const ids = rows.map((r) => r.id);
    const ph = ids.map(() => '?').join(',');
    const vRows = await db.all(`SELECT story_id FROM story_views WHERE viewer_id = ? AND story_id IN (${ph})`, [viewer.id, ...ids]);
    for (const v of vRows) viewedSet.add(v.story_id);
  }

  // Group by author
  const groupMap = new Map();
  for (const r of rows) {
    if (!groupMap.has(r.author_id)) {
      groupMap.set(r.author_id, {
        author: {
          id: r.author_id,
          username: r.author_username,
          displayName: r.author_display_name,
          avatarColor: r.author_avatar_color,
          avatarUrl: r.author_avatar_url || null,
          role: r.author_role || 'user',
        },
        stories: [],
        hasUnseen: false,
      });
    }
    const viewed = viewedSet.has(r.id);
    const grp = groupMap.get(r.author_id);
    grp.stories.push({
      id: r.id,
      kind: r.kind,
      mediaUrl: r.media_url || null,
      caption: r.caption || '',
      bgStyle: r.bg_style || 'purple-blue',
      viewCount: num(r.view_count),
      viewed,
      expiresAt: num(r.expires_at),
      createdAt: num(r.created_at),
    });
    if (!viewed) grp.hasUnseen = true;
  }

  const groups = [...groupMap.values()];
  // Sort: current user first, then unseen, then most recent
  groups.sort((a, b) => {
    if (viewer) {
      if (a.author.id === viewer.id) return -1;
      if (b.author.id === viewer.id) return 1;
    }
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    const aLast = a.stories[a.stories.length - 1]?.createdAt || 0;
    const bLast = b.stories[b.stories.length - 1]?.createdAt || 0;
    return bLast - aLast;
  });

  res.json({ storyGroups: groups });
}));

app.post('/api/stories', requireAuth, upload.single('media'), wrap(async (req, res) => {
  const caption = String(req.body.caption || '').trim().slice(0, 320);
  const bgStyle = String(req.body.bgStyle || 'purple-blue').slice(0, 40);
  let kind = 'text';
  let mediaUrl = null;

  if (req.file) {
    kind = req.file.mimetype.startsWith('video/') ? 'video' : 'image';
    const saved = await saveUploadedFile(req.file);
    mediaUrl = saved.url;
  } else if (!caption) {
    return res.status(400).json({ error: 'Write a story caption or attach a photo/video.' });
  }

  const id = generateId('st_');
  const now = Date.now();
  const expiresAt = now + 24 * 60 * 60 * 1000; // 24 hours
  await db.run(
    `INSERT INTO stories (id, author_id, kind, media_url, caption, bg_style, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, req.user.id, kind, mediaUrl, caption, bgStyle, expiresAt, now]
  );

  res.status(201).json({
    story: { id, kind, mediaUrl, caption, bgStyle, viewCount: 0, viewed: true, expiresAt, createdAt: now },
  });
}));

app.post('/api/stories/:id/view', requireAuth, wrap(async (req, res) => {
  const st = await db.get(`SELECT id, author_id FROM stories WHERE id = ?`, [req.params.id]);
  if (!st) return res.status(404).json({ error: 'Story not found.' });
  if (st.author_id !== req.user.id) {
    await db.run(
      `INSERT INTO story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING`,
      [st.id, req.user.id, Date.now()]
    );
  }
  res.json({ ok: true });
}));

app.delete('/api/stories/:id', requireAuth, wrap(async (req, res) => {
  const st = await db.get(`SELECT * FROM stories WHERE id = ?`, [req.params.id]);
  if (!st) return res.status(404).json({ error: 'Story not found.' });
  const isStaff = req.user.role === 'owner' || req.user.role === 'moderator';
  if (st.author_id !== req.user.id && !isStaff) {
    return res.status(403).json({ error: 'You can only delete your own stories.' });
  }
  if (st.media_url) await deleteUploadedUrl(st.media_url);
  await db.run(`DELETE FROM stories WHERE id = ?`, [st.id]);
  res.json({ ok: true });
}));

// -------------------- DISCOVER --------------------
app.get('/api/discover', wrap(async (req, res) => {
  const viewer = await getCurrentUser(req);
  const hotDebatesRows = await db.all(
    `${BASE_POST_SELECT} WHERE p.tone IN ('critical', 'question')
     ORDER BY ((SELECT COUNT(*) FROM comments cm WHERE cm.post_id = p.id) * 3 + (SELECT COUNT(*) FROM post_reactions r WHERE r.post_id = p.id)) DESC, p.created_at DESC LIMIT 3`
  );
  const audioRows = await db.all(
    `${BASE_POST_SELECT} WHERE EXISTS (SELECT 1 FROM post_media m WHERE m.post_id = p.id AND m.kind = 'audio')
     ORDER BY p.created_at DESC LIMIT 4`
  );
  const topCommRows = await db.all(
    `SELECT c.*, (SELECT COUNT(*) FROM community_members cm WHERE cm.community_id = c.id) as mc
     FROM communities c ORDER BY mc DESC, c.created_at DESC LIMIT 4`
  );
  const trendingTags = (await db.all(`SELECT tag, COUNT(*) as count FROM post_hashtags GROUP BY tag ORDER BY count DESC LIMIT 8`))
    .map((t) => ({ tag: t.tag, count: num(t.count) }));
  const suggestedUsersRows = await db.all(
    `SELECT * FROM users ${viewer ? 'WHERE id != ?' : ''} ORDER BY created_at DESC LIMIT 4`,
    viewer ? [viewer.id] : []
  );

  res.json({
    hotDebates: await hydratePosts(hotDebatesRows, viewer?.id || null),
    audioHighlights: await hydratePosts(audioRows, viewer?.id || null),
    topCommunities: await hydrateCommunities(topCommRows, viewer?.id || null),
    trendingTags,
    suggestedUsers: await hydrateUsers(suggestedUsersRows, viewer?.id || null),
  });
}));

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

async function start() {
  await initSchema();
  if (isCloudStorage) await ensureStorageBucket();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Logiveil server running at http://localhost:${PORT} (DB: ${isPostgres ? 'PostgreSQL' : 'SQLite'}, Media: ${isCloudStorage ? 'Supabase Storage' : 'Local'})`);
  });
}

start().catch((err) => {
  console.error('Failed to start Logiveil server:', err);
  process.exit(1);
});
