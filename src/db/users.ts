import { pool } from './index.ts';
import type { DbUser } from './schema.ts';

interface UserRow {
  id: number;
  uid: string;
  email: string;
  display_name: string | null;
  created_at: Date | string;
}

function mapUserRow(row: UserRow): DbUser {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.display_name,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName?: string | null
): Promise<DbUser> {
  try {
    const result = await pool.query<UserRow>(
      `INSERT INTO users (uid, email, display_name)
       VALUES ($1, $2, $3)
       ON CONFLICT (uid) DO UPDATE
         SET email = EXCLUDED.email,
             display_name = EXCLUDED.display_name
       RETURNING id, uid, email, display_name, created_at`,
      [uid, email, displayName ?? null]
    );

    return mapUserRow(result.rows[0]);
  } catch (error) {
    console.error('Database query failed in getOrCreateUser:', error);
    throw new Error('Failed to synchronize user profile.', { cause: error });
  }
}
