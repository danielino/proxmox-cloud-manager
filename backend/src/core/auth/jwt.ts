import jwt from 'jsonwebtoken';
import type { UserRole } from '@cloud-manager/shared';

export interface JwtPayload {
  sub: string; // userId
  username: string;
  role: UserRole;
  iat?: number;
  exp?: number;
}

export interface TokenPair {
  token: string;
  expiresAt: string;
}

function getSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET environment variable is not set');
  return secret;
}

function getExpiresIn(): string {
  return process.env.JWT_EXPIRES_IN ?? '8h';
}

export function signToken(payload: Omit<JwtPayload, 'iat' | 'exp'>): TokenPair {
  const expiresIn = getExpiresIn();
  const token = jwt.sign(payload, getSecret(), { expiresIn } as jwt.SignOptions);

  const decoded = jwt.decode(token) as JwtPayload;
  const expiresAt = new Date((decoded.exp ?? 0) * 1000).toISOString();

  return { token, expiresAt };
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, getSecret()) as JwtPayload;
}

export function refreshToken(oldToken: string): TokenPair {
  const payload = verifyToken(oldToken);
  // Force a new iat by using noTimestamp and setting it manually to now+1s,
  // so back-to-back calls within the same second always produce a distinct token.
  const expiresIn = getExpiresIn();
  const iat = Math.floor(Date.now() / 1000) + 1;
  const token = jwt.sign(
    { sub: payload.sub, username: payload.username, role: payload.role, iat },
    getSecret(),
    { expiresIn, noTimestamp: true } as jwt.SignOptions,
  );
  const decoded = jwt.decode(token) as JwtPayload;
  const expiresAt = new Date((decoded.exp ?? 0) * 1000).toISOString();
  return { token, expiresAt };
}

export function decodeTokenUnsafe(token: string): JwtPayload | null {
  return jwt.decode(token) as JwtPayload | null;
}
