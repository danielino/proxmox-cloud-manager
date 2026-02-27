import { describe, it, expect, beforeEach } from 'vitest';
import { signToken, verifyToken, refreshToken, decodeTokenUnsafe } from '../../../src/core/auth/jwt.js';

describe('JWT module', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret-at-least-32-chars-long';
    process.env.JWT_EXPIRES_IN = '1h';
  });

  it('signs a token and returns a token string + expiresAt', () => {
    const { token, expiresAt } = signToken({ sub: 'user-1', username: 'alice', role: 'admin' });
    expect(token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('verifyToken returns correct payload', () => {
    const { token } = signToken({ sub: 'user-1', username: 'alice', role: 'operator' });
    const payload = verifyToken(token);
    expect(payload.sub).toBe('user-1');
    expect(payload.username).toBe('alice');
    expect(payload.role).toBe('operator');
  });

  it('verifyToken throws on tampered token', () => {
    const { token } = signToken({ sub: 'user-1', username: 'alice', role: 'admin' });
    const tampered = token.slice(0, -5) + 'XXXXX';
    expect(() => verifyToken(tampered)).toThrow();
  });

  it('verifyToken throws on expired token', async () => {
    process.env.JWT_EXPIRES_IN = '1ms';
    const { token } = signToken({ sub: 'user-1', username: 'alice', role: 'admin' });
    await new Promise((r) => setTimeout(r, 5));
    expect(() => verifyToken(token)).toThrow();
  });

  it('refreshToken returns new token pair with same payload', () => {
    const { token } = signToken({ sub: 'user-2', username: 'bob', role: 'developer' });
    const { token: refreshed, expiresAt } = refreshToken(token);
    expect(refreshed).not.toBe(token);
    const payload = verifyToken(refreshed);
    expect(payload.sub).toBe('user-2');
    expect(new Date(expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('decodeTokenUnsafe returns payload without verifying', () => {
    const { token } = signToken({ sub: 'user-3', username: 'carol', role: 'admin' });
    const payload = decodeTokenUnsafe(token);
    expect(payload?.sub).toBe('user-3');
  });

  it('throws when JWT_SECRET is not set', () => {
    delete process.env.JWT_SECRET;
    expect(() => signToken({ sub: 'x', username: 'x', role: 'admin' })).toThrow(
      'JWT_SECRET environment variable is not set',
    );
  });
});
