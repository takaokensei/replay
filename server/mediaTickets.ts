import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { pool } from '../src/db/index.ts';
import type { RequestHandler } from 'express';

export interface DriveStreamTicket {
  fileId: string;
  accessToken: string;
  fileName: string;
  mimeType: string;
  expiresAt: number;
}

const secret = process.env.REPLAY_MEDIA_KEY;
if (secret && !/^[a-f0-9]{64}$/i.test(secret)) {
  throw new Error('REPLAY_MEDIA_KEY must contain 32 random bytes encoded as hex');
}
const key = secret ? Buffer.from(secret, 'hex') : null;
export const sharedTickets = Boolean(key);
let initialized: Promise<unknown> | undefined;
async function initialize() {
  initialized ??= pool.query(`CREATE TABLE IF NOT EXISTS replay_media_tickets (
    id text PRIMARY KEY, payload bytea NOT NULL, expires_at timestamptz NOT NULL
  )`).catch(error => {
    initialized = undefined;
    throw error;
  });
  await initialized;
}

// Bind ciphertext to the opaque ticket. No Google credentials in browser URLs or SQL logs.
export async function saveTicket(id: string, entry: DriveStreamTicket) {
  if (!key) return;
  await initialize();
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(id));
  const data = Buffer.concat([nonce, cipher.update(JSON.stringify(entry)), cipher.final(), cipher.getAuthTag()]);
  await pool.query(`WITH expired AS (
    DELETE FROM replay_media_tickets WHERE expires_at <= now()
  ) INSERT INTO replay_media_tickets VALUES ($1,$2,now()+interval '20 minutes')`, [id, data]);
}

export async function revokeTicket(id: string) {
  if (key) await pool.query('DELETE FROM replay_media_tickets WHERE id=$1', [id]);
}

export async function readSharedTicket(id: string): Promise<DriveStreamTicket | null> {
    if (!key || !/^[a-f0-9]{48}$/.test(id)) return null;
    await initialize();
    const { rows } = await pool.query(`UPDATE replay_media_tickets
      SET expires_at=now()+interval '20 minutes'
      WHERE id=$1 AND expires_at>now() RETURNING payload`, [id]);
    const data: Buffer | undefined = rows[0]?.payload;
    if (data) {
      const decipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
      decipher.setAAD(Buffer.from(id));
      decipher.setAuthTag(data.subarray(-16));
      return JSON.parse(Buffer.concat([
        decipher.update(data.subarray(12, -16)), decipher.final(),
      ]).toString());
    }
    return null;
}

export const resolveSharedTicket: RequestHandler = async (req, res, next) => {
  const id = req.path === '/subtitle-autosync' ? req.body?.ticket : req.path.split('/')[2];
  if (!key || typeof id !== 'string' || !/^[a-f0-9]{48}$/.test(id)) return next();
  try {
    res.locals.mediaTicket = await readSharedTicket(id);
  } catch {
    res.status(503).set('Retry-After','2').json({ code: 'SESSION_STORE_UNAVAILABLE' });
    return;
  }
  next();
};
