import bcrypt from 'bcryptjs';
import type { User, UserRole } from '@cloud-manager/shared';
import { queryOne, queryMany, execute } from '../../db/pool.js';
import { NotFoundError, ConflictError, UnauthorizedError } from '../errors.js';

const BCRYPT_ROUNDS = 12;

interface DbUser {
  id: string;
  username: string;
  email: string;
  password_hash: string | null;
  role: UserRole;
  auth_provider: 'local' | 'ldap';
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
}

function toUser(row: DbUser): User {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    role: row.role,
    authProvider: row.auth_provider,
    lastLoginAt: row.last_login_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function createUser(params: {
  username: string;
  email: string;
  password?: string;
  role?: UserRole;
  authProvider?: 'local' | 'ldap';
}): Promise<User> {
  const existing = await queryOne<DbUser>(
    'SELECT id FROM users WHERE username = $1 OR email = $2',
    [params.username, params.email],
  );
  if (existing) throw new ConflictError(`User '${params.username}' already exists`);

  const passwordHash = params.password
    ? await bcrypt.hash(params.password, BCRYPT_ROUNDS)
    : null;

  const row = await queryOne<DbUser>(
    `INSERT INTO users (username, email, password_hash, role, auth_provider)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [
      params.username,
      params.email,
      passwordHash,
      params.role ?? 'developer',
      params.authProvider ?? 'local',
    ],
  );
  return toUser(row!);
}

export async function authenticateLocal(
  username: string,
  password: string,
): Promise<User> {
  const row = await queryOne<DbUser>(
    "SELECT * FROM users WHERE username = $1 AND auth_provider = 'local'",
    [username],
  );
  if (!row || !row.password_hash) throw new UnauthorizedError('Invalid credentials');

  const valid = await bcrypt.compare(password, row.password_hash);
  if (!valid) throw new UnauthorizedError('Invalid credentials');

  await execute(
    'UPDATE users SET last_login_at = NOW() WHERE id = $1',
    [row.id],
  );

  return toUser({ ...row, last_login_at: new Date().toISOString() } as DbUser);
}

// LDAP authentication placeholder — to be implemented with ldapts
export async function authenticateLdap(
  _username: string,
  _password: string,
): Promise<User> {
  throw new Error('LDAP authentication not configured');
}

export async function getUserById(id: string): Promise<User> {
  const row = await queryOne<DbUser>('SELECT * FROM users WHERE id = $1', [id]);
  if (!row) throw new NotFoundError('User', id);
  return toUser(row);
}

export async function getUserByUsername(username: string): Promise<User | undefined> {
  const row = await queryOne<DbUser>(
    'SELECT * FROM users WHERE username = $1',
    [username],
  );
  return row ? toUser(row) : undefined;
}

export async function listUsers(): Promise<User[]> {
  const rows = await queryMany<DbUser>('SELECT * FROM users ORDER BY created_at ASC');
  return rows.map(toUser);
}

export async function updateUser(
  id: string,
  params: { email?: string; role?: UserRole },
): Promise<User> {
  const row = await queryOne<DbUser>('SELECT * FROM users WHERE id = $1', [id]);
  if (!row) throw new NotFoundError('User', id);

  const updated = await queryOne<DbUser>(
    `UPDATE users
     SET email = COALESCE($2, email),
         role  = COALESCE($3, role),
         updated_at = NOW()
     WHERE id = $1
     RETURNING *`,
    [id, params.email ?? null, params.role ?? null],
  );
  return toUser(updated!);
}
