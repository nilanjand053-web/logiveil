import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const UPLOADS_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
export const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
export const SUPABASE_BUCKET = process.env.SUPABASE_BUCKET || 'logiveil-media';

export const isCloudStorage = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

let bucketEnsured = false;

export async function ensureStorageBucket() {
  if (!isCloudStorage || bucketEnsured) return;
  try {
    const check = await fetch(`${SUPABASE_URL}/storage/v1/bucket/${SUPABASE_BUCKET}`, {
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
      },
    });
    if (check.ok) {
      bucketEnsured = true;
      return;
    }
    await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: SUPABASE_BUCKET,
        name: SUPABASE_BUCKET,
        public: true,
        file_size_limit: 26214400, // 25 MB
      }),
    });
    bucketEnsured = true;
  } catch (err) {
    console.error('Supabase bucket init warning:', err.message);
  }
}

export async function saveUploadedFile(file) {
  if (!file) return null;
  const origExt = path.extname(file.originalname || '').toLowerCase();
  const fallbackExt = file.mimetype?.startsWith('audio/') ? '.webm' : '.png';
  const ext = /^[a-z0-9.]{1,8}$/i.test(origExt) ? origExt : fallbackExt;
  const filename = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;

  if (isCloudStorage) {
    await ensureStorageBucket();
    const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${filename}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
        apikey: SUPABASE_SERVICE_ROLE_KEY,
        'Content-Type': file.mimetype || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: file.buffer,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`Cloud upload failed (${res.status}): ${txt.slice(0, 140)}`);
    }
    return {
      url: `${SUPABASE_URL}/storage/v1/object/public/${SUPABASE_BUCKET}/${filename}`,
      filename,
    };
  }

  const target = path.join(UPLOADS_DIR, filename);
  fs.writeFileSync(target, file.buffer);
  return {
    url: `/media/uploads/${filename}`,
    filename,
  };
}

export async function deleteUploadedUrl(url) {
  if (!url) return;
  try {
    if (isCloudStorage && url.includes(`/storage/v1/object/public/${SUPABASE_BUCKET}/`)) {
      const objectPath = url.split(`/storage/v1/object/public/${SUPABASE_BUCKET}/`)[1];
      if (!objectPath) return;
      await fetch(`${SUPABASE_URL}/storage/v1/object/${SUPABASE_BUCKET}/${objectPath}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          apikey: SUPABASE_SERVICE_ROLE_KEY,
        },
      });
      return;
    }
    if (url.startsWith('/media/uploads/')) {
      const fp = path.join(UPLOADS_DIR, path.basename(url));
      if (fs.existsSync(fp)) fs.unlinkSync(fp);
    }
  } catch (err) {
    console.error('Delete upload warning:', err.message);
  }
}
