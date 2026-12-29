import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SEED_MEDIA_DIR = path.join(__dirname, 'seed-media');
export const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(SEED_MEDIA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const DATABASE_URL = process.env.DATABASE_URL || '';
export const isPostgres = Boolean(DATABASE_URL && /^postgres(ql)?:\/\//i.test(DATABASE_URL));

let pgPool = null;
let sqliteDb = null;

// Convert SQLite-style `?` placeholders to PostgreSQL `$1, $2, ...` outside quoted strings
function toPgSql(sql) {
  let out = '';
  let idx = 1;
  let inSingle = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'" && sql[i - 1] !== '\\') {
      inSingle = !inSingle;
      out += ch;
    } else if (ch === '?' && !inSingle) {
      out += `$${idx++}`;
    } else {
      out += ch;
    }
  }
  return out;
}

export async function connectDb() {
  if (isPostgres) {
    const { default: pg } = await import('pg');
    const isLocal = /localhost|127\.0\.0\.1/i.test(DATABASE_URL);
    pgPool = new pg.Pool({
      connectionString: DATABASE_URL,
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 10,
    });
    await pgPool.query('SELECT 1');
    console.log('Connected to PostgreSQL (permanent cloud storage)');
  } else {
    const { DatabaseSync } = await import('node:sqlite');
    const dbPath = path.join(__dirname, 'logiveil.db');
    sqliteDb = new DatabaseSync(dbPath);
    sqliteDb.exec('PRAGMA journal_mode = WAL;');
    sqliteDb.exec('PRAGMA foreign_keys = ON;');
    console.log('Connected to local SQLite:', dbPath);
  }
}

export const db = {
  async get(sql, params = []) {
    if (isPostgres) {
      const res = await pgPool.query(toPgSql(sql), params);
      return res.rows[0] || undefined;
    }
    return sqliteDb.prepare(sql).get(...params);
  },
  async all(sql, params = []) {
    if (isPostgres) {
      const res = await pgPool.query(toPgSql(sql), params);
      return res.rows;
    }
    return sqliteDb.prepare(sql).all(...params);
  },
  async run(sql, params = []) {
    if (isPostgres) {
      const res = await pgPool.query(toPgSql(sql), params);
      return { changes: res.rowCount || 0 };
    }
    return sqliteDb.prepare(sql).run(...params);
  },
  async exec(sql) {
    if (isPostgres) {
      await pgPool.query(sql);
      return;
    }
    sqliteDb.exec(sql);
  },
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, key] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(key, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export function generateId(prefix = '') {
  return `${prefix}${crypto.randomBytes(8).toString('hex')}`;
}

export function generateInviteCode() {
  return crypto.randomBytes(4).toString('hex').toUpperCase();
}

export async function initSchema() {
  await connectDb();
  const intType = isPostgres ? 'BIGINT' : 'INTEGER';
  const floatType = isPostgres ? 'DOUBLE PRECISION' : 'REAL';

  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      display_name TEXT NOT NULL,
      email TEXT DEFAULT '',
      password_hash TEXT NOT NULL,
      bio TEXT DEFAULT '',
      location TEXT DEFAULT '',
      website TEXT DEFAULT '',
      avatar_color TEXT NOT NULL DEFAULT '#7C3AED',
      avatar_url TEXT,
      banner_url TEXT,
      role TEXT NOT NULL DEFAULT 'user',
      is_banned INTEGER DEFAULT 0,
      referral_code TEXT UNIQUE,
      referred_by TEXT,
      created_at ${intType} NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      expires_at ${intType} NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS follows (
      follower_id TEXT NOT NULL,
      following_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (follower_id, following_id),
      FOREIGN KEY (follower_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (following_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS communities (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL,
      description TEXT DEFAULT '',
      category TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#7C3AED',
      icon TEXT NOT NULL DEFAULT '💬',
      banner_url TEXT,
      rules_json TEXT DEFAULT '[]',
      creator_id TEXT,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (creator_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS community_members (
      community_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      joined_at ${intType} NOT NULL,
      PRIMARY KEY (community_id, user_id),
      FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      community_id TEXT,
      tone TEXT NOT NULL DEFAULT 'thought',
      title TEXT DEFAULT '',
      body TEXT NOT NULL,
      spoiler_note TEXT DEFAULT '',
      quote_post_id TEXT,
      edited_at ${intType},
      created_at ${intType} NOT NULL,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (community_id) REFERENCES communities(id) ON DELETE SET NULL,
      FOREIGN KEY (quote_post_id) REFERENCES posts(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS post_hashtags (
      post_id TEXT NOT NULL,
      tag TEXT NOT NULL,
      PRIMARY KEY (post_id, tag),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS post_media (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      url TEXT NOT NULL,
      filename TEXT DEFAULT '',
      mime_type TEXT DEFAULT '',
      duration_sec ${floatType} DEFAULT 0,
      waveform_json TEXT DEFAULT '[]',
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS post_reactions (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reaction TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (post_id, user_id, reaction),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bookmarks (
      post_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (post_id, user_id),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS poll_options (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      label TEXT NOT NULL,
      sort_order INTEGER DEFAULT 0,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS poll_votes (
      post_id TEXT NOT NULL,
      option_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (post_id, user_id),
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (option_id) REFERENCES poll_options(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS comments (
      id TEXT PRIMARY KEY,
      post_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      parent_id TEXT,
      body TEXT NOT NULL,
      tone_tag TEXT DEFAULT '',
      image_url TEXT,
      audio_url TEXT,
      audio_duration ${floatType} DEFAULT 0,
      audio_waveform_json TEXT DEFAULT '[]',
      created_at ${intType} NOT NULL,
      FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (parent_id) REFERENCES comments(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS comment_likes (
      comment_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (comment_id, user_id),
      FOREIGN KEY (comment_id) REFERENCES comments(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS conversations (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL DEFAULT 'dm',
      name TEXT DEFAULT '',
      description TEXT DEFAULT '',
      icon TEXT DEFAULT '👥',
      color TEXT DEFAULT '#7C3AED',
      avatar_url TEXT,
      is_public INTEGER DEFAULT 0,
      invite_code TEXT UNIQUE,
      owner_id TEXT,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS conversation_members (
      conversation_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      last_read_at ${intType} DEFAULT 0,
      joined_at ${intType} NOT NULL,
      PRIMARY KEY (conversation_id, user_id),
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS messages (
      id TEXT PRIMARY KEY,
      conversation_id TEXT NOT NULL,
      sender_id TEXT NOT NULL,
      body TEXT DEFAULT '',
      image_url TEXT,
      audio_url TEXT,
      audio_duration ${floatType} DEFAULT 0,
      audio_waveform_json TEXT DEFAULT '[]',
      reply_to_id TEXT,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE,
      FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (reply_to_id) REFERENCES messages(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      actor_id TEXT,
      type TEXT NOT NULL,
      entity_type TEXT DEFAULT '',
      entity_id TEXT DEFAULT '',
      message TEXT NOT NULL,
      is_read INTEGER DEFAULT 0,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS blocks (
      blocker_id TEXT NOT NULL,
      blocked_id TEXT NOT NULL,
      created_at ${intType} NOT NULL,
      PRIMARY KEY (blocker_id, blocked_id),
      FOREIGN KEY (blocker_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (blocked_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS reports (
      id TEXT PRIMARY KEY,
      reporter_id TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      reason TEXT NOT NULL,
      details TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'open',
      reviewed_by TEXT,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (reporter_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (reviewed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS stories (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'text', -- 'text' | 'image' | 'video'
      media_url TEXT,
      caption TEXT DEFAULT '',
      bg_style TEXT DEFAULT 'purple-blue',
      expires_at ${intType} NOT NULL,
      created_at ${intType} NOT NULL,
      FOREIGN KEY (author_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS story_views (
      story_id TEXT NOT NULL,
      viewer_id TEXT NOT NULL,
      viewed_at ${intType} NOT NULL,
      PRIMARY KEY (story_id, viewer_id),
      FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE CASCADE,
      FOREIGN KEY (viewer_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_stories_expires ON stories(expires_at DESC);
    CREATE INDEX IF NOT EXISTS idx_stories_author ON stories(author_id);

    CREATE INDEX IF NOT EXISTS idx_posts_community ON posts(community_id);
    CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_posts_author ON posts(author_id);
    CREATE INDEX IF NOT EXISTS idx_hashtags_tag ON post_hashtags(tag);
    CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id);
    CREATE INDEX IF NOT EXISTS idx_reactions_post ON post_reactions(post_id);
    CREATE INDEX IF NOT EXISTS idx_messages_conv ON messages(conversation_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, is_read, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_follows_follower ON follows(follower_id);
    CREATE INDEX IF NOT EXISTS idx_follows_following ON follows(following_id);
    CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_blocks_blocker ON blocks(blocker_id);
  `);

  // Safe migrations
  if (isPostgres) {
    await db.exec(`ALTER TABLE users ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'user';`);
    await db.exec(`ALTER TABLE users ADD COLUMN IF NOT EXISTS is_banned INTEGER DEFAULT 0;`);
    await db.exec(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;`);
    await db.exec(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by TEXT;`);
  } else {
    const userCols = (await db.all(`PRAGMA table_info(users)`)).map((c) => c.name);
    if (!userCols.includes('role')) await db.exec(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user';`);
    if (!userCols.includes('is_banned')) await db.exec(`ALTER TABLE users ADD COLUMN is_banned INTEGER DEFAULT 0;`);
    if (!userCols.includes('referral_code')) await db.exec(`ALTER TABLE users ADD COLUMN referral_code TEXT;`);
    if (!userCols.includes('referred_by')) await db.exec(`ALTER TABLE users ADD COLUMN referred_by TEXT;`);
  }

  // Backfill referral_code for any existing users who don't have one yet
  const missingRef = await db.all(`SELECT id FROM users WHERE referral_code IS NULL OR referral_code = ''`);
  for (const row of missingRef) {
    await db.run(`UPDATE users SET referral_code = ? WHERE id = ?`, [generateInviteCode(), row.id]);
  }

  await db.run(`INSERT INTO site_settings (key, value) VALUES ('announcement', '') ON CONFLICT (key) DO NOTHING`);
  await db.run(`INSERT INTO site_settings (key, value) VALUES ('daily_prompt', '') ON CONFLICT (key) DO NOTHING`);
}

export function extractHashtags(text) {
  const matches = String(text || '').match(/#([a-zA-Z0-9_]{2,32})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 10);
}

export function extractMentions(text) {
  const matches = String(text || '').match(/@([a-zA-Z0-9_]{3,32})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 10);
}

export async function createNotification({ userId, actorId, type, entityType = '', entityId = '', message }) {
  if (!userId || userId === actorId) return;
  try {
    await db.run(
      `INSERT INTO notifications (id, user_id, actor_id, type, entity_type, entity_id, message, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [generateId('n_'), userId, actorId || null, type, entityType, entityId, message, Date.now()]
    );
  } catch {}
}
